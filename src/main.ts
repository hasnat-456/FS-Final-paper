import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import {
  Body,
  Controller,
  Get,
  Post,
  UseGuards,
  Module,
  Param,
  Query,
  Req,
  Injectable,
  ExecutionContext,
  BadRequestException,
  UnauthorizedException,
  ValidationPipe,
  Header,
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import { static as files, Request, Response, NextFunction } from "express";
import { compare, hashSync } from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomUUID, randomBytes } from "node:crypto";
import { hostname } from "node:os";
import { collectDefaultMetrics, register, Histogram } from "prom-client";
import { init, close, db, Ledger } from "./store";
import { Command, Login, Proposal, label } from "./folio";
import { current } from "./catalogue";
import {
  collection,
  model,
  recommend,
  engineFor,
  withAllowance,
  probability,
  Reading,
} from "./evidence";
const secret = process.env.JWT_SECRET || randomBytes(48).toString("hex");
if (
  process.env.DATABASE_URL &&
  (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32)
)
  throw new Error("Set a shared signing key");
const credentials = new Map(
  ["curator", "examiner", "historian"].map((role) => {
    const pass = process.env[role.toUpperCase() + "_PASSWORD"];
    if (process.env.DATABASE_URL && !pass)
      throw new Error("Configure role passwords");
    return [role, hashSync(pass || role + "-local", 10)];
  }),
);
const auth = { issuer: "palimpsest", audience: "console" };
const latency = new Histogram({
  name: "palimpsest_http_seconds",
  help: "HTTP latency",
  labelNames: ["method", "status", "route"],
  buckets: [0.005, 0.02, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
});
collectDefaultMetrics();
/** Unmatched paths share one value, which keeps the label bounded. */
const routeOf = (req: Request) => String(req.route?.path || "other");
const version = (at?: string) => {
  if (at === undefined) return undefined;
  if (!/^\d{1,9}$/.test(at)) throw new BadRequestException("Invalid version");
  return Number(at);
};
const release = process.env.RELEASE || "local";
@Catch()
class Failures implements ExceptionFilter {
  catch(error: any, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const res = http.getResponse<Response>();
    if (res.headersSent) return;
    const code = error?.driverError?.code || error?.code;
    let status = 500,
      message: unknown = "Unexpected failure";
    if (error instanceof HttpException) {
      status = error.getStatus();
      const body: any = error.getResponse();
      message = typeof body === "string" ? body : body.message;
    } else if (code === "55P03") {
      status = 503;
      message = "The folio is busy. Retry with the same command key";
    } else if (code === "23505") {
      status = 409;
      message = "Another decision was accepted first";
    } else if (error?.status >= 400 && error?.status < 500) {
      status = error.status;
      message = error.message;
    } else if (
      /^(08|57P|ECONN|ENOTFOUND|EAI_AGAIN|ETIMEDOUT)/.test(String(code)) ||
      /connect|terminated|timeout/i.test(String(error?.message))
    ) {
      status = 503;
      message = "The archive database is unavailable. Nothing was accepted";
    }
    if (status >= 500)
      console.error(
        JSON.stringify({
          event: "failure",
          request: res.getHeader("X-Request-Id"),
          code,
          reason: error?.message,
        }),
      );
    res.status(status).json({
      statusCode: status,
      message: Array.isArray(message) ? message.join("; ") : message,
      request: res.getHeader("X-Request-Id"),
    });
  }
}
@Injectable()
class Session {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    try {
      const payload = jwt.verify(
        String(req.headers.authorization || "").replace(/^Bearer /, ""),
        secret,
        { ...auth, algorithms: ["HS256"] },
      );
      req.actor = payload.sub;
    } catch {
      throw new UnauthorizedException();
    }
    if (req.params.id && !/^[a-z0-9-]{1,40}$/.test(req.params.id))
      throw new BadRequestException("Invalid folio");
    return true;
  }
}
@Controller()
class Public {
  @Get("health") async health() {
    await db.query("SELECT 1");
    return { ok: true, node: hostname(), release, ...current };
  }
  @Get("metrics")
  @Header("Content-Type", "text/plain; version=0.0.4")
  metrics() {
    return register.metrics();
  }
  @Post("login") async login(@Body() input: Login) {
    if (!(await compare(input.password, credentials.get(input.name)!)))
      throw new UnauthorizedException();
    return {
      role: input.name,
      token: jwt.sign({}, secret, {
        ...auth,
        subject: input.name,
        expiresIn: "45m",
      }),
    };
  }
}
@Controller("api")
@UseGuards(Session)
class ConsoleApi {
  constructor(private readonly ledger: Ledger) {}
  @Get("collection") async collection(@Query("folio") id?: string) {
    if (id === undefined) return { ...collection, model, revisions: current };
    if (!/^[a-z0-9-]{1,40}$/.test(id))
      throw new BadRequestException("Invalid folio");
    const e = engineFor(await this.ledger.read(id));
    return { ...e.c, model: e.m, revisions: e.revisions };
  }
  @Get("seam") seam(
    @Query("ink") ink: string,
    @Query("fibres") fibres: string,
    @Query("gap") gap: string,
  ) {
    const number = (v: string, top: number) => {
      if (!/^\d+(\.\d+)?$/.test(v ?? "") || Number(v) > top)
        throw new BadRequestException("Seam readings are out of range");
      return Number(v);
    };
    const x = {
      ink: number(ink, 100),
      fibres: number(fibres, 100),
      gap: number(gap, 25),
    };
    return { ...x, p: probability(x), model: current.model };
  }
  @Get("folio/:id/plan") async plan(
    @Param("id") id: string,
    @Query("at") at?: string,
  ) {
    return recommend(await this.ledger.read(id, version(at)));
  }
  /** Read-only comparisons: omit, blank or keep only some readings. */
  @Get("folio/:id/analysis") async analysis(
    @Param("id") id: string,
    @Query("at") at?: string,
    @Query("omit") omit?: string,
    @Query("blank") blank?: string,
    @Query("only") only?: string,
    @Query("allowance") allowance?: string,
  ) {
    const s = await this.ledger.read(id, version(at));
    const list = (v?: string) => String(v ?? "").split(",");
    const readings = s.readings
      .filter((r: Reading) => !list(omit).includes(r.test))
      .filter((r: Reading) => only === undefined || list(only).includes(r.test))
      .map((r: Reading) =>
        list(blank).includes(r.test) ? { ...r, answer: "blank" } : r,
      );
    let engine = engineFor(s);
    if (allowance !== undefined) {
      if (!/^\d{1,2}$/.test(allowance))
        throw new BadRequestException("Invalid allowance");
      engine = withAllowance(engine, Number(allowance));
    }
    return engine.analyse(readings);
  }
  @Get("folio/:id/explanation") async explanation(
    @Param("id") id: string,
    @Query("at") at?: string,
  ) {
    const s = await this.ledger.read(id, version(at));
    return engineFor(s).explain(s.readings);
  }
  /** Everything an independent checker needs, and no credentials. */
  @Get("folio/:id/package") async package(
    @Param("id") id: string,
    @Query("at") at?: string,
  ) {
    const s = await this.ledger.read(id, version(at));
    const e = engineFor(s);
    return {
      format: "palimpsest-evidence-1",
      folio: id,
      version: s.version,
      release,
      revisions: e.revisions,
      collection: e.c,
      model: e.m,
      state: s,
      explanation: e.explain(s.readings),
      label: label(s),
      journal: (await this.ledger.events(id)).filter(
        (x) => x.version <= s.version,
      ),
    };
  }
  @Post("folio/:id/check") async check(
    @Param("id") id: string,
    @Body() input: Proposal,
    @Query("at") at?: string,
  ) {
    const s = await this.ledger.read(id, version(at));
    return engineFor(s).inspect(input.key, s.readings);
  }
  /** Like check, but explains each broken rule. */
  @Post("folio/:id/examine") async examine(
    @Param("id") id: string,
    @Body() input: Proposal,
    @Query("at") at?: string,
  ) {
    const s = await this.ledger.read(id, version(at));
    return engineFor(s).examine(input.key, s.readings);
  }
  @Get("folio/:id") state(@Param("id") id: string, @Query("at") at?: string) {
    return this.ledger.read(id, version(at));
  }
  @Get("folio/:id/events") events(@Param("id") id: string) {
    return this.ledger.events(id);
  }
  @Post("folio/:id") command(
    @Param("id") id: string,
    @Body() c: Command,
    @Req() req: Request & { actor: string; request: string },
  ) {
    return this.ledger.apply(id, c, req.actor, { request: req.request });
  }
}
@Module({ controllers: [Public, ConsoleApi], providers: [Session, Ledger] })
class App {}
async function main() {
  await init();
  const app = await NestFactory.create(App);
  app.useGlobalFilters(new Failures());
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  );
  app.use((req: Request, res: Response, next: NextFunction) => {
    const given = String(req.headers["x-request-id"] || "");
    const request = /^[A-Za-z0-9-]{8,64}$/.test(given) ? given : randomUUID(),
      stop = latency.startTimer();
    res.setHeader("X-Request-Id", request);
    res.setHeader("X-Node", hostname());
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    Object.assign(req, { request });
    res.on("finish", () => {
      const seconds = stop({
        method: req.method,
        status: String(res.statusCode),
        route: routeOf(req),
      });
      console.log(
        JSON.stringify({
          request,
          node: hostname(),
          method: req.method,
          path: req.path,
          status: res.statusCode,
          seconds,
        }),
      );
    });
    next();
  });
  app.use(files("public"));
  await app.listen(
    Number(process.env.PORT || 3000),
    process.env.HOST || "127.0.0.1",
  );
}
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.once(signal, () => {
    void close().finally(() => process.exit(0));
  });
main().catch((e) => {
  console.error(JSON.stringify({ event: "startup-failed", reason: e.message }));
  process.exit(1);
});
