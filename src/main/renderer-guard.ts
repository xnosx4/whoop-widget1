const RELOAD_REASONS = new Set(["crashed", "killed", "abnormal-exit", "oom", "integrity-failure", "launch-failed"]);

/** How many times one window may be reloaded after the renderer dies. */
export const MAX_RENDERER_RELOADS = 3;

export function rendererReloadDecision(reason: string, reloadsAlready: number): "reload" | "leave" {
  if (!RELOAD_REASONS.has(reason)) return "leave";
  if (reloadsAlready >= MAX_RENDERER_RELOADS) return "leave";
  return "reload";
}
