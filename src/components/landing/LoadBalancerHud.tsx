import { useEffect, useState } from "react";
import { SectionLoadBalancer, type LoadBalancerTelemetry } from "@/lib/sectionLoadBalancer";
import { Cpu, CheckCircle2, Loader2, Minimize2, Sparkles } from "lucide-react";

export function LoadBalancerHud() {
  const showHud =
    import.meta.env.DEV &&
    typeof window !== "undefined" &&
    (window.location.search.includes("debug=1") || window.sessionStorage?.getItem("anavaya-dev-hud") === "1");
  const [telemetry, setTelemetry] = useState<LoadBalancerTelemetry>(() => SectionLoadBalancer.getTelemetry());
  const [collapsed, setCollapsed] = useState(true);

  useEffect(() => {
    if (!showHud) return;
    return SectionLoadBalancer.subscribeTelemetry(setTelemetry);
  }, [showHud]);

  if (!showHud) return null;

  const allLoaded = telemetry.loadedCount >= telemetry.totalRegistered && telemetry.totalRegistered > 0;

  return (
    <aside
      aria-label="Load Balancer Telemetry"
      className="relative z-10 mx-5 my-4 text-[11px] select-none font-mono lg:fixed lg:bottom-5 lg:left-5 lg:z-40 lg:m-0"
    >
      {collapsed ? (
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="group flex min-h-9 items-center gap-2 rounded-[10px] border border-border bg-card/85 px-3 py-1.5 backdrop-blur-md transition-colors hover:border-primary/45 hover:bg-card focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <span className="relative flex h-2 w-2">
            {!allLoaded ? (
              <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
            ) : (
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500/85" />
            )}
          </span>
          <span className="font-medium text-muted-foreground group-hover:text-foreground">
            Load Balancer: {telemetry.loadedCount}/{telemetry.totalRegistered}
          </span>
          <Cpu className="h-3.5 w-3.5 text-muted-foreground/80 group-hover:text-primary" aria-hidden="true" />
        </button>
      ) : (
        <div className="w-72 max-w-full rounded-[12px] border border-border bg-card/95 p-3.5 shadow-lg backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-border/50 pb-2">
            <div className="flex items-center gap-1.5 font-sans font-semibold text-xs text-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              <span>Section Load Balancer</span>
            </div>
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse load balancer telemetry"
              className="grid size-11 place-items-center rounded-lg text-muted-foreground transition hover:text-foreground"
            >
              <Minimize2 className="h-3 w-3" />
            </button>
          </div>

          <div className="mt-2.5 space-y-2 text-muted-foreground">
            <div className="flex items-center justify-between">
              <span>Preloader Lock:</span>
              <span
                className={`font-semibold ${
                  telemetry.isPreloaderActive ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                {telemetry.isPreloaderActive ? "Holding" : "Released"}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span>Loaded Progress:</span>
              <span className="font-semibold text-foreground">
                {telemetry.loadedCount} / {telemetry.totalRegistered}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span>Active Hydration:</span>
              <span className="max-w-[130px] truncate text-primary font-semibold">
                {telemetry.activeLoadingId ?? (allLoaded ? "All Complete" : "Yielding CPU")}
              </span>
            </div>

            {/* Progress Bar */}
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted/50">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300"
                style={{
                  width: `${
                    telemetry.totalRegistered > 0
                      ? (telemetry.loadedCount / telemetry.totalRegistered) * 100
                      : 0
                  }%`,
                }}
              />
            </div>

            {/* Status List preview */}
            <div className="max-h-28 overflow-y-auto pt-1 space-y-1 text-[10px]">
              {Object.entries(telemetry.sections).map(([id, status]) => (
                <div key={id} className="flex items-center justify-between text-muted-foreground/80">
                  <span className="truncate max-w-[170px]">{id}</span>
                  <span className="flex items-center gap-1">
                    {status === "loaded" ? (
                      <CheckCircle2 className="h-2.5 w-2.5 text-emerald-500" />
                    ) : status === "loading" ? (
                      <Loader2 className="h-2.5 w-2.5 animate-spin text-amber-500" />
                    ) : (
                      <span className="text-muted-foreground/40">queued</span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
