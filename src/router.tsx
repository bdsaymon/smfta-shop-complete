import "./lib/uuid-polyfill";
import { createElement, useEffect, type ComponentType } from "react";
import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { hydrateClientLanguage } from "./i18n";

const HYDRATION_WRAPPED = Symbol("smftaHydrationWrapped");

type MaybePreloadableComponent = ComponentType<any> & {
  preload?: () => Promise<unknown>;
  [HYDRATION_WRAPPED]?: boolean;
};

/**
 * Wraps a child route component without adding any DOM nodes so that
 * `hydrateClientLanguage()` runs strictly inside the child `<Suspense>`
 * boundary's commit phase (never before a `<Lazy>` child route finishes
 * hydrating).
 */
function withHydrationSignal(Comp: MaybePreloadableComponent): MaybePreloadableComponent {
  if (Comp[HYDRATION_WRAPPED]) return Comp;
  const Wrapped: MaybePreloadableComponent = function HydrationSignalRoute(props: any) {
    useEffect(() => {
      hydrateClientLanguage();
    }, []);
    return createElement(Comp, props);
  };
  Wrapped[HYDRATION_WRAPPED] = true;
  Object.defineProperty(Wrapped, "preload", {
    get: () => Comp.preload,
    set: (val) => {
      Comp.preload = val;
    },
    configurable: true,
  });
  return Wrapped;
}

export const getRouter = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60 * 1000, // 5 min — avoid refetch storms
        gcTime: 10 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: 1,
      },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    scrollRestorationBehavior: "instant",
    defaultStaleTime: 2 * 60 * 1000,
    defaultGcTime: 10 * 60 * 1000,
    defaultPreload: "intent",
    defaultPreloadDelay: 50,
    defaultPreloadStaleTime: 2 * 60 * 1000,
  });

  for (const route of Object.values(router.routesById) as Array<{
    id?: string;
    options?: { component?: MaybePreloadableComponent };
  }>) {
    if (!route || route.id === rootRouteId) continue;
    if (typeof route.options?.component === "function" && !route.options.component[HYDRATION_WRAPPED]) {
      route.options.component = withHydrationSignal(route.options.component);
    }
  }

  return router;
};
