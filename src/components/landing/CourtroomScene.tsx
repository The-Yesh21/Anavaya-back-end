import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { mountCourtroom } from "./courtroomView";
import "./courtroom-scene.css";

export function CourtroomScene() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ReturnType<typeof mountCourtroom> | null>(null);
  const pauseMotion = useRef(false);
  const [paused, setPaused] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const element = host.current!;
    let disposed = false;
    import("./courtroomView").then(({ mountCourtroom }) => {
      if (disposed) return;
      view.current = mountCourtroom(element, () => pauseMotion.current);
      setReady(true);
    }).catch(() => {
      // The CSS poster also renders before WebGL is ready.
    });
    return () => {
      disposed = true;
      view.current?.dispose();
      view.current = null;
    };
  }, []);

  function toggleMotion() {
    pauseMotion.current = !pauseMotion.current;
    setPaused(pauseMotion.current);
    view.current?.refresh();
  }

  return (
    <figure className="court-model" aria-label="Courtroom with a judge, witness, two lawyers, jury and gallery">
      <div ref={host} className="court-canvas" />
      {ready && <button type="button" className="court-pause" onClick={toggleMotion}
        aria-label={paused ? "Resume courtroom motion" : "Pause courtroom motion"} aria-pressed={paused}>
        {paused ? <Play size={16} /> : <Pause size={16} />}
      </button>}
    </figure>
  );
}
