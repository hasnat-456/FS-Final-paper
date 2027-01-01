# Individual work record

Name: Muhammad Hasnat. Roll number: 241814. Course: CS 301 L, BSCS-5C.

## What was done by AI at the student's request

Claude implemented the changes listed in docs/AI-RECORD.md. The commits after the `baseline` tag carry a co-author line that says so. `git log baseline..main` lists them.

## What the student did

- Gave the instructions and priorities, supplied the repository and GitHub access, and freed the disk and restarted Docker during the work.
- Changes I made myself, with file and commit: none before submission, apart from this record.
- Files I read and can explain: none read in full before submission.
- Checks I ran myself, with the result: I signed in to the running application and opened folio "ali" as curator. It moved to version 1 with the finding Disputed, 32 arrangements, and 16 denials against 16 affirmations. I also checked GitHub Actions and found that runs 1 to 7 had failed. In run 7, the container scan had found a critical vulnerability and blocked the release.
- Something I questioned, and why: I asked why all three roles see the same pages. The paper lets every role read, while the backend restricts each role's actions.

## Self-review

- The weakest part of this release, in my judgement: there is no peer-reviewed pull request, and the container scan failed in run 7.
- The change I made and verified for the demonstration: not done before submission.

## Usability observation

The paper asks for an independent user to find a superseded transcript and its reason. This was not done.