import { useEffect, useLayoutEffect, useRef } from "react";
import { panelCollisionGap, panelEdgePadding, pushPanels, resolvePanelPosition } from "./panels";
import { getPanelState, getSetting, setPanelState, subscribeLayout } from "./layoutStore";

const gap = panelCollisionGap;
const originalPanelWidth = 512;
const originalPanelHeight = 320;
const minPanelWidth = originalPanelWidth * 0.8;
const maxPanelWidth = originalPanelWidth * 1.4;
const minPanelHeight = originalPanelHeight * 0.8;
const maxPanelHeight = originalPanelHeight * 1.4;
const resizeOvershoot = 12;
const clear = (x, y, width, height, rect) =>
  x + width + gap <= rect.x || rect.x + rect.width + gap <= x || y + height + gap <= rect.y || rect.y + rect.height + gap <= y;

export function useFixedPanel(registry, key, ref, { active = true, getRect } = {}) {
  const getRectRef = useRef(getRect);
  getRectRef.current = getRect;

  useLayoutEffect(() => {
    if (!registry || !active) return;
    registry.set(key, {
      rect: () => {
        if (getRectRef.current) return getRectRef.current();
        const { x, y, width, height } = ref.current.getBoundingClientRect();
        return { x, y, width, height };
      },
      shift: () => 0,
      shiftX: () => 0,
      fixed: true,
    });
    for (const entry of registry.values()) {
      if (!entry.fixed) entry.reconcile?.();
    }
    return () => registry.delete(key);
  }, [registry, key, active]);
}

export function usePanel(panelId, registry, options = {}) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const panel = useRef(null);
  const size = useRef({ width: 0, height: 0 });
  const targetSize = useRef({ width: 0, height: 0 });
  const desired = useRef({ x: 0, y: 0 });
  const desiredSize = useRef({ width: 0, height: 0 });
  const position = useRef({ x: 0, y: 0 });
  const target = useRef({ x: 0, y: 0 });
  const rotation = useRef(0);
  const drag = useRef(null);
  const resizing = useRef(null);
  const resizeReturn = useRef(null);
  const frame = useRef(null);
  const lastTime = useRef(null);
  const pendingPersist = useRef(false);

  const setDragCursor = (active) => {
    if (active) document.documentElement.dataset.cursor = "grabbing";
    else if (document.documentElement.dataset.cursor === "grabbing") delete document.documentElement.dataset.cursor;
    document.dispatchEvent(new CustomEvent("noxium-cursor"));
  };
  const snap = (value) => Math.round(value * window.devicePixelRatio) / window.devicePixelRatio;
  const move = (point, rot = rotation.current) => {
    position.current = point;
    rotation.current = rot;
    panel.current.style.translate = `${snap(point.x)}px ${snap(point.y)}px`;
    panel.current.style.rotate = Math.abs(rot) < 0.01 ? "" : `${rot.toFixed(3)}deg`;
  };
  const persist = () => {
    setPanelState(panelId, {
      x: position.current.x,
      y: position.current.y,
      width: size.current.width,
      height: size.current.height,
    });
  };
  const settle = (point) => {
    target.current = point;
    move(point, 0);
    panel.current.style.transformOrigin = "";
    frame.current = lastTime.current = null;
    if (pendingPersist.current) {
      pendingPersist.current = false;
      persist();
    }
  };

  const self = useRef({
    rect: () => ({ ...position.current, ...size.current }),
    shift: (dy) => {
      const maxY = Math.max(panelEdgePadding, window.innerHeight - size.current.height - panelEdgePadding);
      const applied = Math.min(maxY, position.current.y + dy) - position.current.y;
      if (applied <= 0) return 0;
      target.current = { x: target.current.x, y: target.current.y + applied };
      move({ x: position.current.x, y: position.current.y + applied });
      return applied;
    },
    shiftX: (dx) => {
      const maxX = Math.max(panelEdgePadding, window.innerWidth - size.current.width - panelEdgePadding);
      const applied = Math.max(panelEdgePadding, Math.min(maxX, position.current.x + dx)) - position.current.x;
      if (applied === 0) return 0;
      target.current = { x: target.current.x + applied, y: target.current.y };
      move({ x: position.current.x + applied, y: position.current.y });
      return applied;
    },
  });
  const others = () => [...registry.values()]
    .filter((entry) => entry !== self.current && (entry.fixed || getSetting("panelCollision", false)))
    .map((entry) => entry.rect());

  const pushOffFixed = ({ smooth = false } = {}) => {
    if (smooth && drag.current?.started) return;
    const { width, height } = size.current;
    const fixed = [...registry.values()].filter((entry) => entry.fixed).map((entry) => entry.rect());
    const hit = (x, y) => fixed.some((rect) => !clear(x, y, width, height, rect));
    const current = target.current;
    if (!hit(current.x, current.y)) return;
    const maxX = Math.max(panelEdgePadding, window.innerWidth - width - panelEdgePadding);
    const maxY = Math.max(panelEdgePadding, window.innerHeight - height - panelEdgePadding);
    const bound = (x, y) => ({
      x: Math.max(panelEdgePadding, Math.min(maxX, x)),
      y: Math.max(panelEdgePadding, Math.min(maxY, y)),
    });
    const candidates = fixed.flatMap((rect) => [
      bound(rect.x - gap - width, current.y),
      bound(rect.x + rect.width + gap, current.y),
      bound(current.x, rect.y - gap - height),
      bound(current.x, rect.y + rect.height + gap),
    ]);
    const valid = candidates
      .filter((point) => !hit(point.x, point.y))
      .sort((a, b) => Math.hypot(a.x - current.x, a.y - current.y) - Math.hypot(b.x - current.x, b.y - current.y));
    const best = valid[0] ?? fixed
      .flatMap((rect) => [
        bound(rect.x - gap - width, rect.y - gap - height),
        bound(rect.x + rect.width + gap, rect.y - gap - height),
        bound(rect.x - gap - width, rect.y + rect.height + gap),
        bound(rect.x + rect.width + gap, rect.y + rect.height + gap),
      ])
      .filter((point) => !hit(point.x, point.y))
      .sort((a, b) => Math.hypot(a.x - current.x, a.y - current.y) - Math.hypot(b.x - current.x, b.y - current.y))[0];
    if (!best) return;
    if (smooth) {
      target.current = best;
      desired.current = best;
      pendingPersist.current = true;
      frame.current ??= requestAnimationFrame(animate);
      return;
    }
    cancelAnimationFrame(frame.current);
    settle(best);
  };

  self.current.reconcile = () => pushOffFixed({ smooth: true });

  useLayoutEffect(() => {
    const natural = { width: panel.current.offsetWidth, height: panel.current.offsetHeight };
    const saved = getPanelState(panelId);
    const bounds = {
      width: Math.max(1, Math.min(saved?.width ?? natural.width, maxPanelWidth, window.innerWidth - panelEdgePadding * 2)),
      height: Math.max(1, Math.min(saved?.height ?? natural.height, maxPanelHeight, window.innerHeight - panelEdgePadding * 2)),
    };
    panel.current.style.width = `${bounds.width}px`;
    panel.current.style.height = `${bounds.height}px`;
    size.current = bounds;
    targetSize.current = bounds;
    const maxX = Math.max(panelEdgePadding, window.innerWidth - bounds.width - panelEdgePadding);
    const maxY = Math.max(panelEdgePadding, window.innerHeight - bounds.height - panelEdgePadding);
    const center = {
      x: (panelEdgePadding + maxX) / 2,
      y: (panelEdgePadding + maxY) / 2,
    };
    const xs = new Set([panelEdgePadding, maxX, center.x]);
    const ys = new Set([panelEdgePadding, maxY, center.y]);
    for (let x = panelEdgePadding + 12; x < maxX; x += bounds.width + 12) xs.add(x);
    for (let y = panelEdgePadding + 12; y < maxY; y += bounds.height + 12) ys.add(y);

    const rects = others();
    const maxSavedX = Math.max(panelEdgePadding, window.innerWidth - bounds.width - panelEdgePadding);
    const maxSavedY = Math.max(panelEdgePadding, window.innerHeight - bounds.height - panelEdgePadding);
    const savedPosition = saved
      ? {
          x: Math.max(panelEdgePadding, Math.min(saved.x, maxSavedX)),
          y: Math.max(panelEdgePadding, Math.min(saved.y, maxSavedY)),
        }
      : null;
    const placed = savedPosition ??
      [...xs]
        .flatMap((x) => [...ys].map((y) => ({ x, y })))
        .sort((a, b) => Math.hypot(a.x - center.x, a.y - center.y) - Math.hypot(b.x - center.x, b.y - center.y))
        .find(({ x, y }) => rects.every((rect) => clear(x, y, bounds.width, bounds.height, rect))) ?? center;
    settle(placed);
    const adopt = optionsRef.current.adoptDrag;
    if (adopt) {
      const grabX = adopt.x - placed.x;
      const grabY = adopt.y - placed.y;
      drag.current = {
        id: adopt.pointerId,
        dx: grabX,
        dy: grabY,
        grabX,
        grabY,
        samples: [{ x: adopt.x, y: adopt.y, time: performance.now() }],
        started: true,
        adopted: true,
        startX: adopt.x,
        startY: adopt.y,
        tab: null,
        pulling: false,
      };
      panel.current.style.transformOrigin = `${grabX}px ${grabY}px`;
      setDragCursor(true);
    }
    desired.current = placed;
    desiredSize.current = saved?.width && saved?.height ? bounds : natural;
    registry.set(panelId, self.current);
    pushOffFixed();
    desired.current = target.current;
    return () => {
      registry.delete(panelId);
    };
  }, []);

  useEffect(() => {
    const clamp = () => {
      const maxWidth = Math.max(1, Math.min(maxPanelWidth, window.innerWidth - panelEdgePadding * 2));
      const maxHeight = Math.max(1, Math.min(maxPanelHeight, window.innerHeight - panelEdgePadding * 2));
      const width = Math.min(desiredSize.current.width, maxWidth);
      const height = Math.min(desiredSize.current.height, maxHeight);
      targetSize.current = { width, height };
      target.current = {
        x: Math.max(panelEdgePadding, Math.min(desired.current.x, window.innerWidth - width - panelEdgePadding)),
        y: Math.max(panelEdgePadding, Math.min(desired.current.y, window.innerHeight - height - panelEdgePadding)),
      };
      frame.current ??= requestAnimationFrame(animate);
    };
    const restoreSaved = () => {
      const saved = getPanelState(panelId);
      if (!saved) return;
      const width = Math.max(1, Math.min(saved.width ?? size.current.width, maxPanelWidth, window.innerWidth - panelEdgePadding * 2));
      const height = Math.max(1, Math.min(saved.height ?? size.current.height, maxPanelHeight, window.innerHeight - panelEdgePadding * 2));
      targetSize.current = { width, height };
      desiredSize.current = { width, height };
      target.current = {
        x: Math.max(panelEdgePadding, Math.min(saved.x, window.innerWidth - width - panelEdgePadding)),
        y: Math.max(panelEdgePadding, Math.min(saved.y, window.innerHeight - height - panelEdgePadding)),
      };
      desired.current = target.current;
      frame.current ??= requestAnimationFrame(animate);
    };
    const observer = new ResizeObserver(() => {
      if (frame.current !== null) return;
      size.current = { width: panel.current.offsetWidth, height: panel.current.offsetHeight };
    });
    observer.observe(panel.current);
    const unsubscribeLayout = subscribeLayout(restoreSaved);
    restoreSaved();
    window.addEventListener("resize", clamp);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      observer.disconnect();
      unsubscribeLayout();
      window.removeEventListener("resize", clamp);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      if (drag.current?.started || drag.current?.pulling) setDragCursor(false);
      cancelAnimationFrame(frame.current);
    };
  }, []);

  const animate = (time) => {
    const elapsed = lastTime.current === null ? 16 : time - lastTime.current;
    lastTime.current = time;
    const blend = 1 - Math.exp(-elapsed / 65);
    const current = position.current;
    const goal = target.current;
    const currentSize = size.current;
    const goalSize = targetSize.current;
    let nextSize;
    if (resizeReturn.current) {
      const returnElapsed = Math.max(0, (time - resizeReturn.current.startedAt) / 1000);
      if (returnElapsed >= 0.45) {
        nextSize = goalSize;
        resizeReturn.current = null;
      } else {
        const decay = Math.exp(-12 * returnElapsed);
        const progress = 1 - decay * Math.cos(24 * returnElapsed);
        nextSize = {
          width: resizeReturn.current.start.width + (goalSize.width - resizeReturn.current.start.width) * progress,
          height: resizeReturn.current.start.height + (goalSize.height - resizeReturn.current.start.height) * progress,
        };
      }
    } else {
      nextSize = {
        width: currentSize.width + (goalSize.width - currentSize.width) * blend,
        height: currentSize.height + (goalSize.height - currentSize.height) * blend,
      };
    }
    const next = resolvePanelPosition(
      current,
      { x: current.x + (goal.x - current.x) * blend, y: current.y + (goal.y - current.y) * blend },
      nextSize.width,
      nextSize.height,
      others(),
    );
    size.current = nextSize;
    panel.current.style.width = `${nextSize.width}px`;
    panel.current.style.height = `${nextSize.height}px`;
    const dt = Math.min(0.05, elapsed / 1000);
    const targetTilt = drag.current?.started ? Math.max(-10, Math.min(10, (goal.x - next.x) * 0.22)) : 0;
    const nextRot = rotation.current + (targetTilt - rotation.current) * (1 - Math.exp(-dt * 12));
    const positionSettled = Math.hypot(goal.x - next.x, goal.y - next.y) < 0.5;
    const sizeSettled = !resizeReturn.current && Math.abs(goalSize.width - nextSize.width) < 0.5 && Math.abs(goalSize.height - nextSize.height) < 0.5;
    const rotSettled = Math.abs(nextRot) < 0.05;
    if (positionSettled && sizeSettled && rotSettled) {
      size.current = goalSize;
      panel.current.style.width = `${goalSize.width}px`;
      panel.current.style.height = `${goalSize.height}px`;
      settle(next);
      pushOffFixed();
      if (getSetting("panelCollision", false)) pushPanels(panelId, registry);
      return;
    }
    move(next, nextRot);
    frame.current = requestAnimationFrame(animate);
  };

  const onPointerDown = (event) => {
    const dragSurface = event.target.closest("[data-panel-drag]");
    if (
      event.button !== 0 ||
      event.target.closest("[data-panel-no-drag]") ||
      (event.target.closest("button") && !dragSurface)
    ) return;
    event.preventDefault();
    const grabX = event.clientX - position.current.x;
    const grabY = event.clientY - position.current.y;
    if (!dragSurface) {
      panel.current.style.transformOrigin = `${grabX}px ${grabY}px`;
      setDragCursor(true);
    }
    drag.current = {
      id: event.pointerId,
      dx: grabX,
      dy: grabY,
      grabX,
      grabY,
      samples: [{ x: event.clientX, y: event.clientY, time: performance.now() }],
      started: !dragSurface,
      startX: event.clientX,
      startY: event.clientY,
      tab: event.target.closest("[data-tab-shell]")?.dataset.tabShell ?? null,
      pulling: false,
    };
  };

  const onPointerMove = (event) => {
    const resize = resizing.current;
    if (resize && resize.id === event.pointerId) {
      const availableWidth = Math.max(1, window.innerWidth - resize.x - panelEdgePadding);
      const availableHeight = Math.max(1, window.innerHeight - resize.y - panelEdgePadding);
      const maxWidth = Math.max(1, Math.min(maxPanelWidth, availableWidth));
      const maxHeight = Math.max(1, Math.min(maxPanelHeight, availableHeight));
      const dragMaxWidth = Math.min(maxWidth + resizeOvershoot, window.innerWidth - panelEdgePadding * 2);
      const dragMaxHeight = Math.min(maxHeight + resizeOvershoot, window.innerHeight - panelEdgePadding * 2);
      const minWidth = Math.min(minPanelWidth, maxWidth);
      const minHeight = Math.min(minPanelHeight, maxHeight);
      const deltaX = event.clientX - resize.pointerX;
      const deltaY = event.clientY - resize.pointerY;
      let width;
      let height;

      if (event.metaKey) {
        const scaleX = 1 + deltaX / resize.width;
        const scaleY = 1 + deltaY / resize.height;
        const scale = Math.abs(scaleX - 1) >= Math.abs(scaleY - 1) ? scaleX : scaleY;
        const minScale = Math.max(minWidth / resize.width, minHeight / resize.height);
        const maxScale = Math.min(dragMaxWidth / resize.width, dragMaxHeight / resize.height);
        const uniformScale = Math.min(maxScale, Math.max(minScale, scale));
        width = resize.width * uniformScale;
        height = resize.height * uniformScale;
      } else {
        width = Math.max(minWidth, Math.min(dragMaxWidth, resize.width + deltaX));
        height = Math.max(minHeight, Math.min(dragMaxHeight, resize.height + deltaY));
      }

      targetSize.current = { width, height };
      desiredSize.current = { width, height };
      const nextPosition = {
        x: Math.max(panelEdgePadding, Math.min(resize.x, window.innerWidth - width - panelEdgePadding)),
        y: Math.max(panelEdgePadding, Math.min(resize.y, window.innerHeight - height - panelEdgePadding)),
      };
      target.current = resolvePanelPosition(target.current, nextPosition, width, height, others());
      desired.current = target.current;
      frame.current ??= requestAnimationFrame(animate);
      return;
    }

    const dragging = drag.current;
    if (!dragging || dragging.id !== event.pointerId) return;
    if (dragging.adopted && !(event.buttons & 1)) {
      onPointerUp(event);
      return;
    }
    if (dragging.pulling) {
      const result = optionsRef.current.onTabDrag?.({ phase: "move", tabId: dragging.tab, x: event.clientX, y: event.clientY, pointerId: event.pointerId });
      if (result === "handoff") drag.current = null;
      return;
    }
    if (!dragging.started) {
      const movedX = event.clientX - dragging.startX;
      const movedY = event.clientY - dragging.startY;
      if (Math.hypot(movedX, movedY) < 5) return;
      if (dragging.tab && optionsRef.current.onTabDrag && Math.abs(movedY) > Math.abs(movedX)) {
        dragging.pulling = true;
        setDragCursor(true);
        const result = optionsRef.current.onTabDrag({ phase: "move", tabId: dragging.tab, x: event.clientX, y: event.clientY, pointerId: event.pointerId });
        if (result === "handoff") drag.current = null;
        return;
      }
      dragging.started = true;
      panel.current.style.transformOrigin = `${dragging.grabX}px ${dragging.grabY}px`;
      setDragCursor(true);
    }
    const now = performance.now();
    dragging.samples.push({ x: event.clientX, y: event.clientY, time: now });
    while (dragging.samples.length > 2 && now - dragging.samples[0].time > 80) dragging.samples.shift();
    target.current = resolvePanelPosition(
      target.current,
      { x: event.clientX - dragging.dx, y: event.clientY - dragging.dy },
      size.current.width,
      size.current.height,
      others(),
    );
    desired.current = target.current;
    frame.current ??= requestAnimationFrame(animate);
  };

  const onPointerUp = (event) => {
    if (resizing.current?.id === event.pointerId) {
      const resize = resizing.current;
      const maxWidth = Math.max(1, Math.min(maxPanelWidth, window.innerWidth - resize.x - panelEdgePadding));
      const maxHeight = Math.max(1, Math.min(maxPanelHeight, window.innerHeight - resize.y - panelEdgePadding));
      const start = { ...size.current };
      const overMax = start.width > maxWidth + 0.5 || start.height > maxHeight + 0.5;
      targetSize.current = {
        width: Math.min(targetSize.current.width, maxWidth),
        height: Math.min(targetSize.current.height, maxHeight),
      };
      desiredSize.current = { ...targetSize.current };
      const targetPosition = {
        x: Math.max(panelEdgePadding, Math.min(resize.x, window.innerWidth - targetSize.current.width - panelEdgePadding)),
        y: Math.max(panelEdgePadding, Math.min(resize.y, window.innerHeight - targetSize.current.height - panelEdgePadding)),
      };
      target.current = resolvePanelPosition(target.current, targetPosition, targetSize.current.width, targetSize.current.height, others());
      desired.current = target.current;
      resizeReturn.current = overMax ? { start, startedAt: performance.now() } : null;
      resizing.current = null;
      pendingPersist.current = true;
      frame.current ??= requestAnimationFrame(animate);
      return;
    }

    const dragging = drag.current;
    if (!dragging || dragging.id !== event.pointerId) return;
    drag.current = null;
    if (dragging.pulling) {
      setDragCursor(false);
      optionsRef.current.onTabDrag?.({ phase: "end", tabId: dragging.tab, x: event.clientX, y: event.clientY });
      return;
    }
    if (!dragging.started) return;
    setDragCursor(false);

    const now = performance.now();
    dragging.samples.push({ x: event.clientX, y: event.clientY, time: now });
    const first = dragging.samples[0];
    const last = dragging.samples[dragging.samples.length - 1];
    const elapsed = Math.max(1, last.time - first.time);
    const velocityX = (last.x - first.x) / elapsed;
    const velocityY = (last.y - first.y) / elapsed;
    const cappedDrift = (velocity) => Math.max(-18, Math.min(18, velocity * 60));
    const driftX = Math.abs(velocityX) > 0.12 ? cappedDrift(velocityX) : 0;
    const driftY = Math.abs(velocityY) > 0.12 ? cappedDrift(velocityY) : 0;
    if (driftX === 0 && driftY === 0) {
      pendingPersist.current = true;
      frame.current ??= requestAnimationFrame(animate);
      return;
    }

    target.current = resolvePanelPosition(
      target.current,
      { x: target.current.x + driftX, y: target.current.y + driftY },
      size.current.width,
      size.current.height,
      others(),
    );
    desired.current = target.current;
    pendingPersist.current = true;
    frame.current ??= requestAnimationFrame(animate);
  };

  const onResizeDown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    resizeReturn.current = null;
    targetSize.current = { ...size.current };
    desiredSize.current = { ...size.current };
    resizing.current = {
      id: event.pointerId,
      pointerX: event.clientX,
      pointerY: event.clientY,
      width: size.current.width,
      height: size.current.height,
      x: position.current.x,
      y: position.current.y,
    };
  };

  return {
    panel,
    dragProps: { onPointerDown },
    resizeProps: { onPointerDown: onResizeDown },
  };
}
