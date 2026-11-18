import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { usePersistentState } from "./persist";

describe("usePersistentState", () => {
  beforeEach(() => window.localStorage.clear());

  it("remembers a value between mounts", () => {
    const first = renderHook(() => usePersistentState("test", { status: "", page: 1 }));
    act(() => first.result.current[1]({ status: "open", page: 1 }));
    first.unmount();
    const second = renderHook(() => usePersistentState("test", { status: "", page: 1 }));
    expect(second.result.current[0]).toEqual({ status: "open", page: 1 });
  });

  it("ignores stored values of the wrong shape or broken JSON", () => {
    window.localStorage.setItem("airesumehub:filters:bad", "not json");
    window.localStorage.setItem("airesumehub:filters:shape", JSON.stringify("text"));
    expect(renderHook(() => usePersistentState("bad", 5)).result.current[0]).toBe(5);
    expect(renderHook(() => usePersistentState("shape", { a: 1 })).result.current[0]).toEqual({
      a: 1,
    });
  });
});
