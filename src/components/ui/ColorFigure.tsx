import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  computeFit,
  computeRawFit,
  renderFigureSvg,
  type FigureDef,
  type FitBox
} from '../../lib/colorfigures/engine';
import { FIGURES_REGISTRY, type FigureId } from '../../lib/colorfigures/figures';

export interface ColorFigureProps<TData = unknown> {
  figureId: FigureId;
  progress?: number;
  time?: number;
  weights?: number[];
  data?: TData;
  brandHex?: string;
  raw?: boolean;
  hand?: boolean;
  wobble?: number;
  fitKey?: string;
  className?: string;
  ariaLabel?: string;
  onClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

const EMPTY_WEIGHTS: number[] = [];
const FIT_CACHE = new Map<string, FitBox>();

function ColorFigureInner<TData = unknown>({
  figureId,
  progress = 0,
  time = 0,
  weights,
  data,
  brandHex = '#ef6a4c',
  raw = false,
  hand = true,
  wobble = 1.8,
  fitKey,
  className = '',
  ariaLabel,
  onClick
}: ColorFigureProps<TData>) {
  const reactId = useId();
  const uid = useMemo(() => 'cf' + reactId.replace(/[^a-zA-Z0-9]/g, ''), [reactId]);

  const fig = FIGURES_REGISTRY[figureId] as unknown as FigureDef<TData>;
  const effectiveData = (data ?? fig.defaultData) as TData;

  // Animación suave de weights (e.g. selección de vasos)
  const [animWeights, setAnimWeights] = useState<number[]>(() => weights ?? []);
  const currentWeightsRef = useRef<number[]>(weights ?? []);
  const targetWeightsKey = weights ? weights.join(',') : '';

  useEffect(() => {
    if (!weights) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (
      prefersReduced ||
      currentWeightsRef.current.length !== weights.length
    ) {
      currentWeightsRef.current = weights.slice();
      setAnimWeights(weights.slice());
      return;
    }

    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = now;
      let moving = false;
      const next = currentWeightsRef.current.map((val, idx) => {
        const target = weights[idx] ?? 0;
        const diff = target - val;
        const step = dt * 6;
        if (Math.abs(diff) <= step) return target;
        moving = true;
        return val + Math.sign(diff) * step;
      });
      currentWeightsRef.current = next;
      setAnimWeights(next);
      if (moving) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetWeightsKey]);

  const effectiveWeights = weights ? animWeights : EMPTY_WEIGHTS;

  const resolvedFitKey = `${figureId}:${raw ? 'raw' : 'fit'}:${
    fitKey ?? `${JSON.stringify(effectiveData)}:${weights?.length ?? 0}`
  }`;

  // Cachear encuadre estable a nivel de módulo para reutilizar entre tarjetas e instantes
  const fit = useMemo(() => {
    if (fitKey) {
      const cached = FIT_CACHE.get(resolvedFitKey);
      if (cached) return cached;
    }
    const refWeights = weights ? weights.map(() => 1) : [];
    const box = raw
      ? computeRawFit(fig, effectiveData, refWeights, 8)
      : computeFit(fig, effectiveData, refWeights, 6);
    if (fitKey) {
      FIT_CACHE.set(resolvedFitKey, box);
    }
    return box;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolvedFitKey]);

  const { viewBox, innerHtml } = useMemo(
    () =>
      renderFigureSvg(fig, {
        p: progress,
        T: time,
        pal: brandHex,
        weights: effectiveWeights,
        data: effectiveData,
        hand,
        wobble,
        uid,
        fit
      }),
    [fig, progress, time, brandHex, effectiveWeights, effectiveData, hand, wobble, uid, fit]
  );

  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick(e as unknown as React.MouseEvent<HTMLDivElement>);
              }
            }
          : undefined
      }
      className={`relative select-none flex items-center justify-center ${
        onClick ? 'cursor-pointer' : ''
      } ${className}`}
    >
      <svg
        viewBox={viewBox}
        role="img"
        aria-label={ariaLabel || fig.name}
        className="w-full h-full block overflow-visible"
        dangerouslySetInnerHTML={{ __html: innerHtml }}
      />
    </div>
  );
}

export const ColorFigure = React.memo(ColorFigureInner) as typeof ColorFigureInner;
