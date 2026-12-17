# bowman-ui build-chain audit

| Field  | Value                 |
| ------ | --------------------- |
| Issue  | re-cinq/bowman-ui#286 |
| Status | Shipped               |

Nothing failed a build when an advisory landed in what `npm ci` installs, so a vulnerable package could sit in the tree that builds and signs `dist/` until someone ran `npm audit` by hand. The `build-chain` job in `.github/workflows/ci.yml` now audits that tree on every pull request, every push to `main` and once a week. `.github/workflows/publish.yml` runs the same two checks before anything is staged on npm.

## The job

- The `build-chain` job runs on every pull request, every push to `main` and every Monday at 07:00 UTC, on a schedule committed in the workflow, so an advisory published after a merge turns the next run red without waiting for a pull request ([validated by runs the build-chain job on pull requests, pushes to main and every Monday at 07:00 UTC @c7cb9c54](../../tests/build-chain.test.ts#L35)).
- It holds a read-only token (`permissions: contents: read`) and checks out with `persist-credentials: false` ([validated by gives the build-chain job a read-only token and a checkout that keeps no credentials @ba6c18a6](../../tests/build-chain.test.ts#L49)).
- It installs with `npm ci --ignore-scripts` through the shared setup action and builds nothing. It then runs `npm run check:audit`, then `npm run check:action-pins` ([validated by installs with npm ci --ignore-scripts, builds nothing, then runs the audit and the action pins @fbf3fc54](../../tests/build-chain.test.ts#L59)).

## The audit

- `scripts/check-audit.mjs` runs `npm audit --json` with no other argument, so the report covers the whole tree, dev included. No workflow, action or script narrows it with `omit=dev` ([validated by asks npm for the whole tree, dev included: npm audit --json and no other argument @a29ce88e](../../tests/check-audit.test.ts#L80), [validated by never narrows the audit to production dependencies: no workflow, action or script says omit=dev @a57bb601](../../tests/build-chain.test.ts#L129)).
- It exits 1 on any advisory at `high` or `critical` that no acknowledgement covers. For each blocking finding it prints one line: the severity, package, installed version, affected range, GHSA id and title, and either "a direct dependency" or the package it is reached through ([validated by exits 1 on an unacknowledged critical advisory, naming its severity, package, installed version, range, GHSA id and a direct dependency @f63611ed](../../tests/check-audit.test.ts#L88), [validated by names the package a transitive finding is reached through, and fabricates no advisory when two packages reach each other @e6a4d883](../../tests/check-audit.test.ts#L105)).
- npm's report names a dependent only when that dependent is vulnerable too. For a transitive finding whose dependents are not, the line names the dependencies the project, or one of its workspaces, declares that pull it in, as `npm explain` traces the install back ([validated by names the dependencies the project and its workspaces declare that pull a transitive finding in, as npm explain reports them @fb4d77b6](../../tests/check-audit.test.ts#L319)).
- Each pair of package and advisory is one finding. An advisory reached twice counts once, and two advisories on one package stay apart even when neither carries a GHSA url ([validated by reports an advisory reached twice through via once, not twice @4ba7e0f3](../../tests/check-audit.test.ts#L249), [validated by keeps two advisories on one package apart when neither carries a GHSA url @0cd588b2](../../tests/check-audit.test.ts#L269)).
- A report npm could not produce fails the run rather than reading as clean. That covers npm's registry-failure document, output that is not JSON, and a report with counts but no vulnerabilities map ([validated by refuses to report clean on npm's registry-failure document @e3b22dc5](../../tests/check-audit.test.ts#L225), [validated by refuses to report clean when npm prints no JSON at all @353c341f](../../tests/check-audit.test.ts#L234), [validated by refuses a report carrying metadata counts but no vulnerabilities map @1b58cfbd](../../tests/check-audit.test.ts#L241)).
- It exits 0 when nothing at `high` or above is left unacknowledged ([validated by exits 0 on a clean report with no acknowledgements file @05de443d](../../tests/check-audit.test.ts#L210)).

## Acknowledgements

- An acknowledgement lives in `.github/audit-acknowledgements.json` and carries `advisory`, `package`, `why`, `expires` (an ISO date) and `acknowledged_by`. It covers that one advisory in that one package and nothing else, except that one naming the package the advisory is filed against also covers the packages that inherit it, but only while `package-lock.json` marks every installed copy of that package dev-only ([validated by exits 0 when an acknowledgement names that advisory in that package @552fc8e9](../../tests/check-audit.test.ts#L143), [validated by still exits 1 on a second unacknowledged advisory in an otherwise acknowledged package @8deb53da](../../tests/check-audit.test.ts#L167), [validated by exits 0 on a dependent when the acknowledgement names the package the advisory is filed against and every copy is dev-only @dca33a8c](../../tests/check-audit.test.ts#L409), [validated by still exits 1 on the dependent when one installed copy of that package is not dev-only @8763c798](../../tests/check-audit.test.ts#L421), [validated by still exits 1 on the dependent when no lockfile shows the copies are dev-only @2e1153d8](../../tests/check-audit.test.ts#L436)).
- No acknowledgement is open-ended (NIS-2 Art. 21). One that has expired, lacks one of its five fields or whose advisory blocks nothing in the current audit fails the run as well. One for a package that a run leaves out stays while its advisory is still reported, because npm hands an inherited advisory to dependents in no fixed order ([validated by exits 1 on an acknowledgement whose expiry has passed, naming it by advisory and package @e82b54bf](../../tests/check-audit.test.ts#L183), [validated by exits 1 on an acknowledgement missing one of its five fields @4651029f](../../tests/check-audit.test.ts#L196), [validated by lets an acknowledgement cover no other advisory in its package, and reports it as stale @2cd7cdd7](../../tests/check-audit.test.ts#L154), [validated by keeps an acknowledgement for a dependent that a run leaves out while the advisory is still reported @e65eb6ae](../../tests/check-audit.test.ts#L447), [validated by reports an acknowledgement as stale once its advisory blocks nothing @5e7f1cee](../../tests/check-audit.test.ts#L455)).
- The file is committed as `[]`, because the tree was clean at `high` and above when this merged ([validated by commits the acknowledgements as an array whose every entry carries the five fields and an ISO expiry @51a506a7](../../tests/build-chain.test.ts#L112)).

## Action pins

- `scripts/check-action-pins.mjs` exits 0 against every committed workflow and composite action under `.github/` ([validated by exits 0 against every committed workflow and composite action under .github/ @29a33d98](../../tests/check-action-pins.test.ts#L13)).
- It exits 1 on a reference pinned to anything but a 40-hex commit SHA, naming the file, the line and the reference ([validated by exits 1 on a reference pinned to a tag, naming the file, the line and the reference @76dff675](../../tests/check-action-pins.test.ts#L25)).
- It parses the YAML rather than grepping lines, so it catches a tag written in flow style and a tag inside a composite action. It skips the `./` and `docker://` references a SHA cannot pin ([validated by exits 1 on a tag written in YAML flow style, which no line grep reads @39356608](../../tests/check-action-pins.test.ts#L34), [validated by exits 1 on a tag inside a composite action that a workflows-only scan would pass @030f9eb3](../../tests/check-action-pins.test.ts#L43), [validated by accepts a 40-hex commit SHA and skips the local ./ and docker:// references it cannot pin @c118704a](../../tests/check-action-pins.test.ts#L21)).

## Each package's own advisories

- The `check:package-advisories` script in `package.json` runs `scripts/check-package-advisories.mjs` over the root, `examples/chat-demo` and `examples/rsc-fixture`, so it reads all three lockfiles ([validated by installs both examples, then runs check:package-advisories over the three trees, after the audit and the action pins, on the Monday schedule and by hand only, giving the workflow's token to the check alone @87e31543](../../tests/build-chain.test.ts#L206), [validated by fails on an advisory rated high or critical in any of the three lockfiles, naming the lockfile, and lists lower ratings without failing @d1871928](../../tests/check-package-advisories.test.ts#L156)).
- For each package a lockfile names, it asks the GitHub repository that the installed `package.json` names for the advisories that repository has published. It exits 1 on one rated high or critical that covers the installed version, naming the lockfile, and lists lower ratings without failing ([validated by fails on an advisory rated high or critical in any of the three lockfiles, naming the lockfile, and lists lower ratings without failing @d1871928](../../tests/check-package-advisories.test.ts#L156), [validated by asks each repository once, however many of the three lockfiles name it, and judges its advisories against each @804a0e61](../../tests/check-package-advisories.test.ts#L210)).
- It asks each repository once, however many of the three lockfiles name it, and judges that repository's advisories against each lockfile that names it ([validated by asks each repository once, however many of the three lockfiles name it, and judges its advisories against each @804a0e61](../../tests/check-package-advisories.test.ts#L210)).
- It exits 0 when no advisory rated high or critical covers an installed version, saying how many packages, repositories and lockfiles it read ([validated by passes when no advisory rated high or critical covers an installed version, saying how many packages, repositories and lockfiles it read @b50aac43](../../tests/check-package-advisories.test.ts#L242)).
- A package whose `package.json` names no GitHub repository is listed as unread, and the run does not fail on it ([validated by lists the packages whose package.json names no GitHub repository, whose advisories it cannot read, without failing @d902489d](../../tests/check-package-advisories.test.ts#L303)).
- A repository GitHub cannot answer for fails the run, naming the repository and the reason, and the last line says to run the check again by hand ([validated by fails, naming the repository and the reason, when GitHub cannot answer for a repository's advisories @072cc3b8](../../tests/check-package-advisories.test.ts#L277)).
- A package a lockfile names but `npm ci` did not install fails the run as well, so an example left uninstalled never reads as clean ([validated by fails on a package an example's lockfile names that npm ci did not install, so an example left uninstalled never reads as clean @cf55d270](../../tests/check-package-advisories.test.ts#L291)).
- It stops with exit status 1, naming the lockfile, when one of the directories it is given holds no `package-lock.json` ([validated by stops with exit status 1, naming the lockfile, when one of the three directories holds no package-lock.json @e4455d46](../../tests/check-package-advisories.test.ts#L321)).
- An optional package that is not installed, such as one built for another platform, is counted as unread, and the run does not fail on it ([validated by counts an optional package that is not installed, such as one built for another platform, as unread without failing @f012052e](../../tests/check-package-advisories.test.ts#L334)).
- A repository that GitHub answers with 404 is reported as having no public repository, and the run does not fail on it ([validated by reports a repository GitHub answers with 404 as having no public repository, without failing @8a68d962](../../tests/check-package-advisories.test.ts#L356)).
- A range the check cannot read is quoted. One rated high or critical fails the run, and a lower one is listed ([validated by quotes a range it cannot read, failing on one rated high or critical and listing a lower one @e863f938](../../tests/check-package-advisories.test.ts#L374)).
- The `build-chain` job runs it last, after the audit and the action pins, on the Monday schedule and on a run by hand, never on a pull request or a push to `main`. Before it, the job installs both examples with `npm ci --ignore-scripts`. The check's step alone sets an environment: `GITHUB_TOKEN`, the workflow's token, which is read-only. Neither the workflow nor the job sets one ([validated by installs both examples, then runs check:package-advisories over the three trees, after the audit and the action pins, on the Monday schedule and by hand only, giving the workflow's token to the check alone @87e31543](../../tests/build-chain.test.ts#L206), [validated by gives the build-chain job a read-only token and a checkout that keeps no credentials @ba6c18a6](../../tests/build-chain.test.ts#L49)).

## Before a publish

- `.github/workflows/publish.yml` runs `npm run check:build-chain` as the last step of `verify`, and the publish job needs `verify`. So an advisory published after the release commit merged still blocks the release ([validated by runs both checks last in publish.yml's verify job, which the publish job needs before it stages anything @bb3cf24e](../../tests/build-chain.test.ts#L77)).
- The release guards are unchanged: the tag gate still refuses a prerelease, and the version is still staged with `--provenance` ([validated by keeps the release guards: the stable-version tag check and a staged publish with --provenance @b33a65db](../../tests/build-chain.test.ts#L87)).
- The `check:build-chain` script in `package.json` runs `check:audit` and then `check:action-pins` ([validated by chains both checks behind one package.json script, check:build-chain @2c03538d](../../tests/build-chain.test.ts#L96)).

## Installing and updating

- `npm ci` needs neither `--legacy-peer-deps` nor `--force`, and no workflow, action, script or `.npmrc` passes either flag ([validated by installs without --legacy-peer-deps or --force anywhere in .github/, scripts/ or .npmrc @879917d4](../../tests/build-chain.test.ts#L133)).
- `README.md` states the one supported install: `npm install @re-cinq/bowman-ui` from the registry, with neither flag ([validated by states the one supported install in README.md: npm install from the registry, with neither flag @7abe86b8](../../tests/build-chain.test.ts#L192)).
- `.github/dependabot.yml` already matched what this audit relies on and is unchanged. It updates npm and actions weekly and groups only dev minors and patches, so majors and the two runtime dependencies arrive one per pull request, each of which runs the `build-chain` job ([validated by updates npm and actions weekly, grouping only dev minors and patches, so majors and runtime dependencies arrive one per PR @8d00f6f8](../../tests/build-chain.test.ts#L137)).

## Rationale

- **The two scripts are HAL Engine's, byte for byte.** `scripts/check-audit.mjs` comes from re-cinq/HALEngine@cd0047b48846 and `scripts/check-action-pins.mjs` from re-cinq/HALEngine@89285c155749, unmodified apart from one header line naming the source. No shared CI package exists, so the duplication is deliberate. The issue called the pin check `check-action-pins.sh`, but HAL's is `check-action-pins.mjs`, and that is the one copied. It runs on Bowman's own `scripts/lib/repo-root.mjs`, which was already identical to HAL's, and it imports `yaml`, now a direct devDependency ([validated by keeps both scripts byte-identical to the HAL Engine commit their one header line names @a647715c](../../tests/build-chain.test.ts#L168)).
- **The advisory check is HAL Engine's too, byte for byte.** Its source is re-cinq/HALEngine@26e6d60189c0, and it is unmodified apart from one header line naming that commit ([validated by keeps check-package-advisories.mjs byte-identical to the HAL Engine commit its one header line names @380a46ea](../../tests/build-chain.test.ts#L245)).
- **The audit alone could not see what maintainers publish.** It reads only the advisories GitHub has reviewed for its database, which can trail a maintainer's own by weeks, and only the root lockfile, while `examples/chat-demo` builds the published Pages site and `examples/rsc-fixture` builds with Next.js. The advisory check asks each package's own repository instead. Because it never runs on a pull request, a run GitHub cannot answer never blocks a merge.
- **ESLint and Prettier skip the three copies.** This repository's double quotes and `curly: all` would rewrite them, and the identity is what keeps them reviewable against their source ([validated by keeps ESLint and Prettier off all three copies of HAL Engine's scripts @86248b11](../../tests/build-chain.test.ts#L263)).
- **The weekly schedule runs all of CI, not the audit alone.** HAL gates its other jobs off the schedule. Here the same `if:` line pushes the consumer and rsc jobs' shared opening over jscpd's 50-token floor. This repository fixes a duplicate by extracting a helper, never by raising the threshold, and Actions has no helper for a job's opening keys. On a public repository the weekly run costs nothing, and it doubles as a check against runner-image drift ([validated by runs every ci.yml job on the weekly schedule too, none gated off it @257e8064](../../tests/build-chain.test.ts#L198)).
- **The issue's premise had moved.** It says `dependencies` is empty, but `dependencies` holds `react-markdown` and `remark-gfm`, which reach every consumer. The full-tree audit covers them along with the build toolchain.

## Known limitations

- A transitive finding names no dependency when `npm explain` cannot trace it either, for instance with no installed tree to walk. The line then reads "reached through an undisclosed path" and the finding still fails the run. That was every finding on this tree until re-cinq/HALEngine#298 taught the script to ask `npm explain`, as the first run below, recorded before that, shows ([validated by says reached through an undisclosed path when npm explain cannot say which dependency pulls a transitive finding in @2c679ccd](../../tests/check-audit.test.ts#L307)).

- The advisory check sees only the advisories published in each package's own GitHub repository, and no acknowledgement covers its findings. One rated high or critical with no fixed release fails the run even when `.github/audit-acknowledgements.json` acknowledges it, so it keeps the Monday run red until a fix ships ([validated by fails on an advisory rated high or critical in any of the three lockfiles, naming the lockfile, and lists lower ratings without failing @d1871928](../../tests/check-package-advisories.test.ts#L156), [validated by fails on an advisory rated high with no fixed release named, even when .github/audit-acknowledgements.json acknowledges it @92a09a5e](../../tests/check-package-advisories.test.ts#L415)).

## Context: the recorded runs (2026-10-29)

Both red branches ran against the real tree of `main` at ec87db4, before its five high advisories were cleared. The green run is this change.

An unacknowledged advisory, with no acknowledgements file, exits 1:

```text
check-audit: high: brace-expansion 5.0.9 installed, affected 4.0.0 - 5.0.11 — GHSA-q2hr-2g5m-vwhr brace-expansion: Quadratic-time expansion of the `{a},b}` rewrite causes CPU denial of service, reached through an undisclosed path
check-audit: high: brace-expansion 5.0.9 installed, affected 4.0.0 - 5.0.11 — GHSA-qhr7-859c-m2p7 brace-expansion: DoS via uncontrolled recursion on nested brace groups causing stack exhaustion, reached through an undisclosed path
check-audit: high: brace-expansion 5.0.9 installed, affected 4.0.0 - 5.0.11 — GHSA-6j4f-fj2g-mc7p brace-expansion: DoS via uncontrolled recursion in parseCommaParts causing stack exhaustion, reached through an undisclosed path
check-audit: high: source-map-js 1.2.1 installed, affected 1.0.0 - 1.2.1 — GHSA-68fv-2mgg-jv7q source-map-js allows event-loop denial of service through indexed source-map section offsets, reached through an undisclosed path
check-audit: high: undici 8.10.2 installed, affected 8.0.0 - 8.12.1 — GHSA-4qv8-2p9j-2685 undici vulnerable to Denial of Service via unbounded memory in the EventSource parser, reached through an undisclosed path
check-audit: high: undici 8.10.2 installed, affected 8.0.0 - 8.12.1 — GHSA-f72v-6w45-q472 undici vulnerable to Subresource Integrity bypass via non-lowercase algorithm tokens, reached through an undisclosed path
check-audit: high: undici 8.10.2 installed, affected 8.0.0 - 8.12.1 — GHSA-xjj6-f33q-929c undici vulnerable to Denial of Service via unhandled error on excessive content-encodings, reached through an undisclosed path
check-audit: high: undici 8.10.2 installed, affected 8.0.0 - 8.12.1 — GHSA-4w7w-5xrc-9h26 undici vulnerable to cache poisoning and cross-user disclosure via cross-origin redirects, reached through an undisclosed path
check-audit: high: undici 8.10.2 installed, affected 8.0.0 - 8.12.1 — GHSA-2m5v-pch6-74hx undici vulnerable to TLS certificate validation bypass via dropped tls options in Agent, reached through an undisclosed path
check-audit: high: undici 8.10.2 installed, affected 8.0.0 - 8.12.1 — GHSA-qrxm-fqhp-jwvm undici vulnerable to Denial of Service via TLS 1.2 certificate-changing renegotiation, reached through an undisclosed path
check-audit: high: undici 8.10.2 installed, affected 8.0.0 - 8.12.1 — GHSA-9fm3-97px-rjf6 undici WebSocket client vulnerable to Denial of Service via unbounded automatic PONG buffering, reached through an undisclosed path
check-audit: high: undici 8.10.2 installed, affected 8.0.0 - 8.12.1 — GHSA-55wc-3pg8-jfw6 undici vulnerable to Denial of Service via unhandled exception in the decompress interceptor, reached through an undisclosed path
check-audit: high: vite 8.3.0 installed, affected 8.3.0 - 8.3.2 — GHSA-698v-4r3x-3vcv launch-editor: escapeCmdArgs() omits % escaping on Windows, reached through an undisclosed path
check-audit: high: vite 8.3.0 installed, affected 8.3.0 - 8.3.2 — GHSA-r825-w8mm-5pxw launch-editor: Editor CLI flag misinterpretation causing arbitrary command execution for some editors, reached through an undisclosed path
check-audit: high: vite 8.3.0 installed, affected 8.3.0 - 8.3.2 — GHSA-587h-7wmj-h5pm launch-editor: `fs.existsSync()` existence check can be bypassed on Windows, reached through an undisclosed path
check-audit: high: vite 8.3.0 installed, affected 8.3.0 - 8.3.2 — GHSA-9jrq-w75r-8gcw Vite: Cross origin script execution through Vite custom middleware, reached through an undisclosed path
check-audit: high: vite 8.3.0 installed, affected 8.3.0 - 8.3.2 — GHSA-rq7h-c2jc-7f22 Vite: Files outside `server.fs.allow` could be served when project paths match system paths on non-Windows machine, reached through an undisclosed path
check-audit: high: vite 8.3.0 installed, affected 8.3.0 - 8.3.2 — GHSA-vfpm-58rq-9qcg Vite: First 4 bytes of files outside of `server.fs` setting is exposed by `?vite-wasm-instance`, reached through an undisclosed path
check-audit: high: zod 4.4.3 installed, affected <4.6.6 — GHSA-mrhx-c7xc-m3w5 Zod can exhaust memory while validating oversized constrained collections, reached through an undisclosed path

check-audit: 19 finding(s).
Fix with `npm audit fix`, or record an acceptance in .github/audit-acknowledgements.json.
```

An expired acknowledgement exits 1 as well. In this run all 19 pairs were acknowledged until 2099-12-31 except the zod advisory, which expired on 2026-10-28:

```text
check-audit: acceptance for GHSA-mrhx-c7xc-m3w5 in "zod" expired 2026-10-28 — recheck it or renew it
check-audit: high: zod 4.4.3 installed, affected <4.6.6 — GHSA-mrhx-c7xc-m3w5 Zod can exhaust memory while validating oversized constrained collections, reached through an undisclosed path

check-audit: 2 finding(s).
Fix with `npm audit fix`, or record an acceptance in .github/audit-acknowledgements.json.
```

This change, with the advisories cleared by #394 and no acknowledgements, exits 0:

```text
check-audit: clean at high and above (3 moderate, 3 low), 0 acceptance(s).
check-action-pins: every uses: reference is SHA-pinned.
```

## Context: the first advisory run (2026-12-17)

Run by hand on a Mac against the three trees of `main` after re-cinq/bowman-ui#466, with the examples installed by the job's own commands. Only KaTeX's low advisory is listed, so the run exits 0:

```text
check-package-advisories: low: katex 0.16.47 in package-lock.json, build only - GHSA-238p-pmpm-9mq7, published 2026-09-21 in KaTeX/KaTeX, fixed in 0.18.2: https://github.com/KaTeX/KaTeX/security/advisories/GHSA-238p-pmpm-9mq7
check-package-advisories: packages that name no GitHub repository, whose advisories are not read: @isaacs/nonrecursive-glob-match 1.1.0, client-only 0.0.1.
check-package-advisories: optional packages not installed on this machine, whose advisories are not read: 187.
check-package-advisories: no advisory rated high or critical covers an installed version. Packages read: 474, from GitHub repositories: 279, in lockfiles: 3. Lower ratings listed above: 1.
```
