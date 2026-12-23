/**
 * SiteReady AI / MizanHSE — Optional AutoGen Orchestrator Adapter
 *
 * Lazy optional binding: zero forced dependencies. When AutoGen is not
 * installed (and no runtime is injected), isAvailable() returns false and run()
 * degrades cleanly to the native zero-dependency runner while preserving all
 * HITL invariants (autoClosure: false, needs_human_approval: true, executed: false).
 */
import { createRequire } from "node:module";
import { clampBounds, assertSafetyInvariants } from "./contracts.mjs";
import { TOOL_SCHEMAS } from "./tool-schemas.mjs";
import { createNativeRunner } from "./native-runner.mjs";

const require = createRequire(import.meta.url);

function hasAutoGenPackage() {
  try {
    require.resolve("autogen");
    return true;
  } catch (_err) {
    return false;
  }
}

export function createAutoGenAdapter(deps = {}) {
  const nativeRunner = createNativeRunner(deps);
  const injectedRuntime = deps.autogenRuntime || null;

  function isAvailable() {
    const hasInjected = Boolean(
      injectedRuntime &&
      (typeof injectedRuntime.runTurn === "function" || typeof injectedRuntime.initiateChat === "function")
    );
    return hasInjected || hasAutoGenPackage();
  }

  function getToolRegistry() {
    return Object.values(TOOL_SCHEMAS).map((s) => ({
      type: "function",
      function: {
        name: s.name,
        description: s.description,
        parameters: s.parameters,
      },
    }));
  }

  async function run(request = {}) {
    const bounds = clampBounds(request.bounds);
    const hasInjected = Boolean(
      injectedRuntime &&
      (typeof injectedRuntime.runTurn === "function" || typeof injectedRuntime.initiateChat === "function")
    );

    if (!hasInjected && !hasAutoGenPackage()) {
      const degraded = await nativeRunner.run({ ...request, bounds });
      return assertSafetyInvariants({
        ...degraded,
        runner: "autogen",
        degradedFrom: "autogen",
        degradedReason: "autogen_package_not_installed",
        humanApprovalRequired: true,
        needs_human_approval: true,
        autoClosure: false,
        executed: false,
      });
    }

    const toolRegistry = getToolRegistry();
    const agReflectFn = hasInjected
      ? async (sanitizedContext, pass) => {
          const payload = {
            context: sanitizedContext,
            pass,
            tools: toolRegistry,
            bounds,
            humanApprovalRequired: true,
            autoClosure: false,
          };
          if (typeof injectedRuntime.runTurn === "function") {
            return injectedRuntime.runTurn(payload);
          }
          return injectedRuntime.initiateChat(payload);
        }
      : request.reflectFn || null;

    const result = await nativeRunner.run({
      ...request,
      bounds,
      reflectFn: agReflectFn,
    });

    return assertSafetyInvariants({
      ...result,
      runner: "autogen",
      humanApprovalRequired: true,
      needs_human_approval: true,
      autoClosure: false,
      executed: false,
    });
  }

  return { name: "autogen", isAvailable, getToolRegistry, run };
}
