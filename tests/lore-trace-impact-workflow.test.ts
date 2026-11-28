import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const workflow = readFileSync(
  resolve(process.cwd(), ".github/workflows/lore-trace-impact.yml"),
  "utf8"
);

const lines = workflow.split("\n");

const stepBlock = (stepName: string): string => {
  const stepIndex = lines.findIndex((line) => line.trim() === `- name: ${stepName}`);

  if (stepIndex === -1) {
    throw new Error(`step not found in workflow: ${stepName}`);
  }

  const nextStepIndex = lines.findIndex(
    (line, index) => index > stepIndex && line.startsWith("      - ")
  );

  return lines.slice(stepIndex, nextStepIndex === -1 ? undefined : nextStepIndex).join("\n");
};

const loreSteps = ["Read graph baseline", "Query Lore impact"];

describe("lore-trace-impact.yml identity auth", () => {
  it("grants id-token: write beside the permissions it already had", () => {
    const permissionsIndex = lines.indexOf("permissions:");
    const closerIndex = lines.findIndex((line, index) => index > permissionsIndex && line === "");

    expect(lines.slice(permissionsIndex + 1, closerIndex).sort()).toEqual([
      "  checks: write",
      "  contents: read",
      "  id-token: write",
      "  pull-requests: write",
    ]);
  });

  it("reads the LORE_INGEST_TOKEN repository secret nowhere", () => {
    expect(workflow).not.toContain("LORE_INGEST_TOKEN");
  });

  it.each(loreSteps)(
    "asks GitHub for an identity token whose audience is the Lore address in %s",
    (stepName) => {
      const step = stepBlock(stepName);

      expect(step).toContain("LORE_CI_AUTH: identity");
      expect(step).toContain("id_token() {");
      expect(step).toContain('-H "Authorization: Bearer ${ACTIONS_ID_TOKEN_REQUEST_TOKEN}"');
      expect(step).toContain('--data-urlencode "audience=${LORE_INGEST_URL}"');
      expect(step).toContain('"${ACTIONS_ID_TOKEN_REQUEST_URL}"');
    }
  );

  it.each(loreSteps)(
    "takes a fresh token for each attempt and retries a 401 once in %s",
    (stepName) => {
      const step = stepBlock(stepName);
      const loopIndex = step.indexOf("for ATTEMPT in 1 2; do");
      const tokenIndex = step.indexOf("LORE_TOKEN=$(id_token)", loopIndex);
      const breakIndex = step.indexOf('[ "$CODE" = "401" ] || break', tokenIndex);

      expect(loopIndex).toBeGreaterThan(-1);
      expect(tokenIndex).toBeGreaterThan(loopIndex);
      expect(breakIndex).toBeGreaterThan(tokenIndex);
    }
  );

  it.each(loreSteps)(
    "passes the Authorization header to curl in a file, never as an argument, in %s",
    (stepName) => {
      const step = stepBlock(stepName);

      expect(step).toContain(
        'printf \'Authorization: Bearer %s\\n\' "${LORE_TOKEN}" > "$AUTH_FILE"'
      );
      expect(step).toContain('-H @"$AUTH_FILE"');
      expect(step).not.toContain('-H "Authorization: Bearer ${LORE_TOKEN}"');
    }
  );

  it("reports a rejected identity token as the reason on 401 and 403", () => {
    expect(stepBlock("Query Lore impact")).toContain(
      '401|403) REASON="Lore rejected the request ($CODE) - GitHub\'s identity token was not accepted for this repository (is id-token: write granted?)." ;;'
    );
  });

  it("checks out full history without persisting the checkout's credentials", () => {
    expect(lines).toContain("          fetch-depth: 0");
    expect(lines).toContain("          persist-credentials: false");
  });
});
