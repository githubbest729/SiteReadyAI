/**
 * SiteReady AI / MizanHSE — Optional LangChain Orchestrator Adapter
 *
 * Lazy optional binding: zero forced dependencies. When @langchain/core is not
 * installed (and no runtime is injected), isAvailable() returns false and run()
 * degrades cleanly to the native zero-dependency runner while preserving all
 * HITL invariants (autoClosure: false, needs_human_approval: true, executed: false).
 */
import { createRequire } from "node:module";
import { clampBounds, assertSafetyInvariants } from "./contracts.mjs";
import { TOOL_SCHEMAS } from "./tool-schemas.mjs";
import { createNativeRunner } from "./native-runner.mjs";

const require = createRequire(import.meta.url);

function hasLangChainPackage() {
  try {
    require.resolve("@langchain/core");
    return true;
  } catch (_err) {
    return false;
  }
}

export function createLangChainAdapter(deps = {}) {
  const nativeRunner = createNativeRunner(deps);
  const injectedRuntime = deps.langchainRuntime || null;

  function isAvailable() {
    return Boolean(injectedRuntime && typeof injectedRuntime.invoke === "function") || hasLangChainPackage();
  }

  function getToolDescriptors() {
    return Object.values(TOOL_SCHEMAS).map((s) => ({
      name: s.name,
      description: s.description,
      schema: s.parameters,
    }));
  }

  async function run(request = {}) {
    const bounds = clampBounds(request.bounds);
    const useInjected = Boolean(injectedRuntime && typeof injectedRuntime.invoke === "function");

    if (!useInjected && !hasLangChainPackage()) {
      const degraded = await nativeRunner.run({ ...request, bounds });
      return assertSafetyInvariants({
        ...degraded,
        runner: "langchain",
        degradedFrom: "langchain",
        degradedReason: "langchain_package_not_installed",
        humanApprovalRequired: true,
        needs_human_approval: true,
        autoClosure: false,
        executed: false,
      });
    }

    const descriptors = getToolDescriptors();
    const lcReflectFn = useInjected
      ? async (sanitizedContext, pass) => {
          return injectedRuntime.invoke({
            context: sanitizedContext,
            pass,
            tools: descriptors,
            bounds,
            humanApprovalRequired: true,
            autoClosure: false,
          });
        }
      : request.reflectFn || null;

    const result = await nativeRunner.run({
      ...request,
      bounds,
      reflectFn: lcReflectFn,
    });

    return assertSafetyInvariants({
      ...result,
      runner: "langchain",
      humanApprovalRequired: true,
      needs_human_approval: true,
      autoClosure: false,
      executed: false,
    });
  }

  return { name: "langchain", isAvailable, getToolDescriptors, run };
}
