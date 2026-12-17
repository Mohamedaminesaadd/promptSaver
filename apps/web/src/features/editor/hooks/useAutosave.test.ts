import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/services/api";
import { RevisionConflictError } from "@/services/vault/vaultRepository";
import type { Note } from "@/types/api";

import { readDraft } from "../lib/drafts";
import { useAutosave } from "./useAutosave";

const NOTE_ID = "0193e0a0-0000-7000-8000-a00000000201";

function note(content: string, revision: string, version = 1): Note {
  return { id: NOTE_ID, content, revision, version } as Note;
}

function setup(save: (content: string, base: string) => Promise<Note>) {
  const saveMock = vi.fn(save);
  const view = renderHook(() =>
    useAutosave({ noteId: NOTE_ID, revision: "r1", content: "start", save: saveMock }),
  );
  return { ...view, save: saveMock };
}

/** Let resolved save promises run their callbacks. */
async function settle() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("useAutosave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves one second after the last change, with the base revision", async () => {
    let revision = 1;
    const { result, save } = setup((content) =>
      Promise.resolve(note(content, `r${String(++revision)}`)),
    );
    act(() => {
      result.current.change("start!");
    });
    expect(result.current.status).toBe("dirty");
    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(save).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(save).toHaveBeenCalledWith("start!", "r1");
    await settle();
    expect(result.current.status).toBe("saved");
    expect(result.current.baseRevision()).toBe("r2");
  });

  it("saves at least every five seconds while typing continues", () => {
    const { result, save } = setup(() => new Promise<Note>(() => undefined));
    for (let step = 0; step < 10; step += 1) {
      act(() => {
        result.current.change(`text ${String(step)}`);
        vi.advanceTimersByTime(600);
      });
    }
    // 10 × 600 ms of steady typing: the idle timer never fires, the 5 s cap does.
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush saves immediately (Ctrl/Cmd+S, blur, navigation)", async () => {
    const { result, save } = setup((content) => Promise.resolve(note(content, "r2")));
    act(() => {
      result.current.change("now");
    });
    let ok = false;
    await act(async () => {
      ok = await result.current.flush();
    });
    expect(ok).toBe(true);
    expect(save).toHaveBeenCalledWith("now", "r1");
  });

  it("on a conflict keeps the local text, writes a draft and stops saving", async () => {
    const server = note("their text", "r9", 2);
    const { result, save } = setup(() =>
      Promise.reject(
        new RevisionConflictError(
          server,
          "c1",
          "r1",
          new ApiError("conflict", 409, "revision_conflict"),
        ),
      ),
    );
    act(() => {
      result.current.change("my text");
    });
    await act(async () => {
      await result.current.flush();
    });
    expect(result.current.status).toBe("conflict");
    expect(result.current.conflict).toMatchObject({ local: "my text", server, conflictId: "c1" });
    expect(readDraft(NOTE_ID)).toMatchObject({ content: "my text", baseRevision: "r1" });

    // Typing on during the conflict never saves over the server version.
    act(() => {
      result.current.change("my text, more");
      vi.advanceTimersByTime(10_000);
    });
    expect(save).toHaveBeenCalledTimes(1);
    expect(readDraft(NOTE_ID)?.content).toBe("my text, more");
  });

  it("keep mine saves the local text against the server's revision", async () => {
    const server = note("their text", "r9", 2);
    const save = vi
      .fn<(content: string, base: string) => Promise<Note>>()
      .mockRejectedValueOnce(
        new RevisionConflictError(
          server,
          null,
          "r1",
          new ApiError("conflict", 409, "revision_conflict"),
        ),
      )
      .mockImplementation((content) => Promise.resolve(note(content, "r10", 3)));
    const { result } = renderHook(() =>
      useAutosave({ noteId: NOTE_ID, revision: "r1", content: "start", save }),
    );
    act(() => {
      result.current.change("mine");
    });
    await act(async () => {
      await result.current.flush();
    });
    await act(async () => {
      await result.current.keepMine();
    });
    expect(save).toHaveBeenLastCalledWith("mine", "r9");
    expect(result.current.status).toBe("saved");
    expect(readDraft(NOTE_ID)).toBeNull();
  });

  it("take server and merge by hand resolve without writing", async () => {
    const server = note("their text", "r9", 2);
    const conflict = () =>
      new RevisionConflictError(
        server,
        null,
        "r1",
        new ApiError("conflict", 409, "revision_conflict"),
      );
    const { result, save } = setup(() => Promise.reject(conflict()));
    act(() => {
      result.current.change("mine");
    });
    await act(async () => {
      await result.current.flush();
    });

    act(() => {
      result.current.mergeManually();
    });
    expect(result.current.manual).toBe(true);
    expect(result.current.status).toBe("dirty");
    expect(result.current.baseRevision()).toBe("r9");
    // Manual mode: no autosave until an explicit save.
    act(() => {
      result.current.change("merged");
      vi.advanceTimersByTime(10_000);
    });
    expect(save).toHaveBeenCalledTimes(1);

    // A new conflict, then take the server version.
    await act(async () => {
      await result.current.flush();
    });
    let text: string | null = null;
    act(() => {
      text = result.current.takeServer();
    });
    expect(text).toBe("their text");
    expect(result.current.status).toBe("saved");
  });

  it("retries after a failed save and keeps a draft meanwhile", async () => {
    const save = vi
      .fn<(content: string, base: string) => Promise<Note>>()
      .mockRejectedValueOnce(new ApiError("offline", 503, "unavailable"))
      .mockImplementation((content) => Promise.resolve(note(content, "r2")));
    const { result } = renderHook(() =>
      useAutosave({ noteId: NOTE_ID, revision: "r1", content: "start", save }),
    );
    act(() => {
      result.current.change("unsent");
    });
    await act(async () => {
      await result.current.flush();
    });
    expect(result.current.status).toBe("error");
    expect(readDraft(NOTE_ID)?.content).toBe("unsent");
    await act(async () => {
      vi.advanceTimersByTime(5_000);
      await Promise.resolve();
    });
    await settle();
    expect(save).toHaveBeenCalledTimes(2);
    expect(result.current.status).toBe("saved");
  });
});
