# Instructions for coding agents

Read `README.md` and `COMPETITORS.md` before proposing product or architectural changes. The project is in discovery; Pomorollo is a working name, not a final brand.

## Product constraints
- Do not turn this into a task manager. No mandatory task lists, project setup, decomposition, account or onboarding before a focus session.
- Prioritize immediate start, independent random work/rest intervals, the dice ritual and reliable timekeeping. Game mechanics should support real work, not compete with it.
- Keep the initial product free to use; do not introduce paid dependencies, mandatory cloud services or monetization without explicit owner approval.
- Distinguish effort (actual time) from outcome (user-reported progress). Do not infer productivity or uninterrupted attention from a running timer alone.
- Treat campaigns, animated combat and AI storytelling as incremental experiments, not requirements for the first prototype.

## Working method
- During development, show changes in a local preview for the owner to test manually. Commit, push, and deploy only after the owner has manually tested the changes and explicitly asked to proceed. Automated checks do not replace manual testing.
- Existing `prototype/random-pomodoro.html` is a historical baseline, not a mandated architecture. Inspect it before editing or replacing it.
- Propose small testable changes. Ask before committing to a framework, license, paid service, backend, or final name. Record significant decisions and distinguish confirmed requirements from hypotheses.
- Test timer boundaries, pause/resume, skip, clock changes, page reload/backgrounding and notification permissions where supported. Do not claim browser notifications work with locked/suspended devices without testing.
- Keep work/rest statistics separate and use actual elapsed time. Preserve user data; avoid transmitting project details externally without explicit consent.
- Prefer simple local/offline implementation where feasible. Document limitations and how to run tests. Use licensed assets only.
- Do not start implementation merely because this folder exists; follow the owner's next request.
