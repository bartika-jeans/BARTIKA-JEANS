import { describe, expect, it } from "vitest";
import { LOW_BLOCK_THRESHOLD, blockState } from "./invoice-block";

const block = (from_no: number, to_no: number, next_no: number) => ({ from_no, to_no, next_no });

describe("blockState", () => {
  it("counts the numbers still unused, inclusive", () => {
    expect(blockState(block(1, 100, 60)).remaining).toBe(41);
    expect(blockState(block(1, 100, 100)).remaining).toBe(1);
  });

  it("is quiet while the till has runway", () => {
    const state = blockState(block(1, 100, 10));
    expect(state.level).toBe("ok");
    expect(state.message).toBeNull();
  });

  it("warns at the threshold, before the numbers run out", () => {
    const state = blockState(block(1, 100, 100 - LOW_BLOCK_THRESHOLD + 1));
    expect(state.level).toBe("low");
    expect(state.remaining).toBe(LOW_BLOCK_THRESHOLD);
    expect(state.message).toContain("بلوك جديد");
  });

  it("says selling has stopped when the block is spent", () => {
    expect(blockState(block(1, 100, 101)).level).toBe("empty");
    expect(blockState(block(1, 100, 101)).remaining).toBe(0);
  });

  it("treats a missing block as empty rather than as a full one", () => {
    expect(blockState(null).level).toBe("empty");
  });
});
