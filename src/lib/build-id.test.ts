import { describe, expect, it } from "vitest";
import { isStaleBuildError } from "./build-id";

describe("stale build detection", () => {
  it("recognises the Next.js message for an action the deployment no longer has", () => {
    expect(
      isStaleBuildError('Server Action "40d0de9bfdbc6c6fbcb1a136acdae72b53d2cccb82" was not found on the server.'),
    ).toBe(true);
    expect(isStaleBuildError("Failed to find Server Action \"abc\".")).toBe(true);
  });

  it("leaves ordinary failures alone", () => {
    expect(isStaleBuildError("المخزون لا يكفي")).toBe(false);
    expect(isStaleBuildError("")).toBe(false);
    expect(isStaleBuildError(null)).toBe(false);
  });
});
