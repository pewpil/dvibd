import type { JSX } from "@solidjs/web";
import { Title } from "@solidjs/meta";
import { revalidate, useNavigate } from "@solidjs/router";
import {
  createMemo,
  createSignal,
  Loading,
  Match,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import { DIAGRAMS, type DiagramEntry } from "../data/diagrams";
import {
  getDiagramSource,
  type DiagramSourceView,
} from "../server/diagramSource";
import { layoutFlowchart } from "../lib/flowchart/layout";
import { DEFAULT_FLOW_METRICS } from "../lib/flowchart/metrics";
import { parseMermaidFlowchart } from "../lib/flowchart/parse-mermaid";
import type {
  FlowDocument,
  FlowIssue,
  FlowLayout,
  FlowParseResult,
} from "../lib/flowchart/types";
import FlowCanvas from "./FlowCanvas";
import ReaderHeader from "./ReaderHeader";
import SourceView, { SOURCE_REGION_ID } from "./SourceView";
import StatePanel from "./StatePanel";
import style from "../styles/components/DiagramReader.module.css";

export interface DiagramReaderProps {
  slug: string;
}

type ReaderOutcome =
  | { readonly kind: "ok"; readonly source: string }
  | { readonly kind: "unsupported" }
  | { readonly kind: "missing" }
  | { readonly kind: "read-error" }
  | { readonly kind: "not-found" };

const MIN_ZOOM: number = 0.5;
const MAX_ZOOM: number = 2;
const ZOOM_STEP_PERCENT: number = 25;

/** Map the typed server result to the reader's designed states. */
function outcomeOf(view: DiagramSourceView): ReaderOutcome {
  switch (view.status) {
    case "ok":
      return { kind: "ok", source: view.source };
    case "unsupported":
      return { kind: "unsupported" };
    case "missing":
      return { kind: "missing" };
    case "unreadable":
      return { kind: "read-error" };
    case "not-found":
      return { kind: "not-found" };
    case "invalid":
      return view.reason === "slug" ? { kind: "not-found" } : { kind: "read-error" };
  }
}

function okOutcome(
  outcome: ReaderOutcome,
): { readonly kind: "ok"; readonly source: string } | null {
  return outcome.kind === "ok" ? outcome : null;
}

function sourcePathFor(entry: DiagramEntry): string | undefined {
  return entry.source === "mermaid"
    ? `docs/diagrams/mermaid/src/${entry.slug}.mmd`
    : undefined;
}

function ReaderFrame(props: {
  title: string;
  header?: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <main id={style.readerFrame}>
      <Title>{props.title}</Title>
      {props.header}
      <div id={style.readerBody}>{props.children}</div>
    </main>
  );
}

function PanelSlot(props: {
  children: JSX.Element;
}): JSX.Element {
  return (
    <div id={style.stateSlot} aria-live="polite">
      <div id={style.panelWidth}>{props.children}</div>
    </div>
  );
}

function ReaderNotFound(props: { onBack: () => void }): JSX.Element {
  return (
    <ReaderFrame title="Diagram not found">
      <PanelSlot>
        <StatePanel
          tone="noMatches"
          title="Diagram not found"
          body="No diagram with that address exists in the library."
          actionLabel="Back to library"
          onAction={props.onBack}
        />
      </PanelSlot>
    </ReaderFrame>
  );
}

function UnsupportedReader(props: { entry: DiagramEntry }): JSX.Element {
  return (
    <ReaderFrame
      title={props.entry.title}
      header={
        <ReaderHeader
          title={props.entry.title}
          typeLabel={props.entry.typeLabel}
          sourcePath={sourcePathFor(props.entry)}
          sourceOpen={false}
          sourceEnabled={false}
          fitEnabled={false}
          sourceRegionId={SOURCE_REGION_ID}
        />
      }
    >
      <PanelSlot>
        <StatePanel
          tone="empty"
          title="This diagram type is not supported yet"
          body="The reader renders flowcharts in this pass. Open the gallery to read the other diagram types."
        />
      </PanelSlot>
    </ReaderFrame>
  );
}

function ReaderState(props: {
  entry: DiagramEntry;
  title: string;
  body: string;
  actionLabel: string;
  onAction: () => void;
}): JSX.Element {
  return (
    <ReaderFrame
      title={props.title}
      header={
        <ReaderHeader
          title={props.entry.title}
          typeLabel={props.entry.typeLabel}
          sourcePath={sourcePathFor(props.entry)}
          sourceOpen={false}
          sourceEnabled={false}
          fitEnabled={false}
          sourceRegionId={SOURCE_REGION_ID}
        />
      }
    >
      <PanelSlot>
        <StatePanel
          tone="noMatches"
          title={props.title}
          body={props.body}
          actionLabel={props.actionLabel}
          onAction={props.onAction}
        />
      </PanelSlot>
    </ReaderFrame>
  );
}

function ReaderLoading(props: { entry: DiagramEntry }): JSX.Element {
  return (
    <ReaderFrame
      title={props.entry.title}
      header={
        <ReaderHeader
          title={props.entry.title}
          typeLabel={props.entry.typeLabel}
          sourcePath={sourcePathFor(props.entry)}
          sourceOpen={false}
          sourceEnabled={false}
          fitEnabled={false}
          sourceRegionId={SOURCE_REGION_ID}
        />
      }
    >
      <div id={style.loadingBlock}>
        <div id={style.skeleton} aria-hidden="true">
          <div />
          <span />
          <div />
          <span />
          <div />
        </div>
        <p id={style.loadingStatus}>Loading diagram.</p>
      </div>
    </ReaderFrame>
  );
}

interface FlowReaderProps {
  entry: DiagramEntry;
  source: string;
  slug: string;
  onRetry: () => void;
}

function FlowReader(props: FlowReaderProps): JSX.Element {
  const [zoom, setZoom] = createSignal<number>(1);
  const [sourceOpen, setSourceOpen] = createSignal<boolean>(false);
  let viewport: HTMLDivElement | undefined;
  let sourceToggle: HTMLButtonElement | undefined;

  const parsed = createMemo<FlowParseResult>(() =>
    parseMermaidFlowchart(props.source),
  );

  const flowDocument = createMemo<FlowDocument | null>(() => {
    const result: FlowParseResult = parsed();
    if (result.document === null) {
      return null;
    }
    const hasError: boolean = result.issues.some(
      (issue: FlowIssue): boolean => issue.severity === "error",
    );
    return hasError ? null : result.document;
  });

  const layout = createMemo<FlowLayout | null>(() => {
    const document: FlowDocument | null = flowDocument();
    return document === null
      ? null
      : layoutFlowchart(document, DEFAULT_FLOW_METRICS);
  });

  const title = createMemo<string>(
    () => flowDocument()?.title ?? props.entry.title,
  );

  const clampZoom = (value: number): number =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));

  const recenter = (scale: number): void => {
    const element: HTMLDivElement | undefined = viewport;
    const current: FlowLayout | null = layout();
    if (element === undefined || current === null) {
      return;
    }
    onSettled(() => {
      element.scrollLeft = Math.max(
        0,
        (current.width * scale - element.clientWidth) / 2,
      );
      element.scrollTop = Math.max(
        0,
        (current.height * scale - element.clientHeight) / 2,
      );
    });
  };

  const applyZoom = (next: number): void => {
    const current: number = zoom();
    const clamped: number = clampZoom(next);
    if (clamped === current) {
      return;
    }
    const element: HTMLDivElement | undefined = viewport;
    if (element === undefined) {
      setZoom(clamped);
      return;
    }
    const centerX: number =
      (element.scrollLeft + element.clientWidth / 2) / current;
    const centerY: number =
      (element.scrollTop + element.clientHeight / 2) / current;
    setZoom(clamped);
    onSettled(() => {
      element.scrollLeft = centerX * clamped - element.clientWidth / 2;
      element.scrollTop = centerY * clamped - element.clientHeight / 2;
    });
  };

  const zoomByStep = (direction: 1 | -1): void => {
    const percent: number =
      Math.round((zoom() * 100) / ZOOM_STEP_PERCENT) * ZOOM_STEP_PERCENT;
    applyZoom((percent + direction * ZOOM_STEP_PERCENT) / 100);
  };

  const fit = (): void => {
    const element: HTMLDivElement | undefined = viewport;
    const current: FlowLayout | null = layout();
    if (element === undefined || current === null) {
      return;
    }
    const scale: number = clampZoom(
      Math.min(
        1,
        element.clientWidth / current.width,
        element.clientHeight / current.height,
      ),
    );
    setZoom(scale);
    recenter(scale);
  };

  const reset = (): void => {
    setZoom(1);
    recenter(1);
  };

  const hideSource = (): void => {
    setSourceOpen(false);
    sourceToggle?.focus();
  };

  return (
    <ReaderFrame
      title={title()}
      header={
        <ReaderHeader
          title={title()}
          typeLabel={props.entry.typeLabel}
          sourcePath={sourcePathFor(props.entry)}
          sourceOpen={sourceOpen()}
          sourceEnabled={true}
          fitEnabled={!sourceOpen() && layout() !== null}
          onToggleSource={() => setSourceOpen((open: boolean): boolean => !open)}
          onFit={fit}
          sourceRegionId={SOURCE_REGION_ID}
          sourceButtonRef={(element: HTMLButtonElement) => {
            sourceToggle = element;
          }}
        />
      }
    >
      <Switch>
        <Match when={sourceOpen()}>
          <SourceView
            source={props.source}
            fileName={`${props.slug}.mmd`}
            title={title()}
            onHide={hideSource}
          />
        </Match>
        <Match when={layout()}>
          {(currentLayout) => (
            <FlowCanvas
              layout={currentLayout()}
              title={title()}
              slug={props.slug}
              zoom={zoom()}
              canZoomIn={zoom() < MAX_ZOOM}
              canZoomOut={zoom() > MIN_ZOOM}
              onZoomIn={() => zoomByStep(1)}
              onZoomOut={() => zoomByStep(-1)}
              onZoom={applyZoom}
              onReset={reset}
              onFit={fit}
              viewportRef={(element: HTMLDivElement) => {
                viewport = element;
              }}
            />
          )}
        </Match>
        <Match when={layout() === null}>
          <PanelSlot>
            <StatePanel
              tone="noMatches"
              title="Could not render this diagram"
              body="The flowchart source could not be parsed. Check the Mermaid syntax and try again."
              actionLabel="Try again"
              onAction={props.onRetry}
            />
          </PanelSlot>
        </Match>
      </Switch>
    </ReaderFrame>
  );
}

function SourceOutcome(props: {
  entry: DiagramEntry;
  view: DiagramSourceView;
  onRetry: () => void;
  onBack: () => void;
}): JSX.Element {
  const outcome = createMemo<ReaderOutcome>(() => outcomeOf(props.view));

  return (
    <Switch>
      <Match when={outcome().kind === "not-found"}>
        <ReaderNotFound onBack={props.onBack} />
      </Match>
      <Match when={outcome().kind === "unsupported"}>
        <UnsupportedReader entry={props.entry} />
      </Match>
      <Match when={outcome().kind === "missing"}>
        <ReaderState
          entry={props.entry}
          title="Source unavailable"
          body="This diagram is listed in the catalog but its source file is missing."
          actionLabel="Back to library"
          onAction={props.onBack}
        />
      </Match>
      <Match when={outcome().kind === "read-error"}>
        <ReaderState
          entry={props.entry}
          title="Could not read this diagram"
          body="The diagram source file could not be read. Try again, or open another diagram."
          actionLabel="Try again"
          onAction={props.onRetry}
        />
      </Match>
      <Match when={okOutcome(outcome())}>
        {(ok) => (
          <FlowReader
            entry={props.entry}
            source={ok().source}
            slug={props.entry.slug}
            onRetry={props.onRetry}
          />
        )}
      </Match>
    </Switch>
  );
}

/**
 * The `/d/:slug` reader. The catalog decides the surface before any read:
 * unknown slugs are Not found, non-flowchart Mermaid and Archify entries are
 * Unsupported type, and only a Mermaid flowchart calls `getDiagramSource`.
 */
export default function DiagramReader(props: DiagramReaderProps): JSX.Element {
  const navigate = useNavigate();

  const entry = createMemo<DiagramEntry | undefined>(() =>
    DIAGRAMS.find(
      (diagram: DiagramEntry): boolean => diagram.slug === props.slug,
    ),
  );

  const source = createMemo<DiagramSourceView | null>(() => {
    const current: DiagramEntry | undefined = entry();
    if (
      current === undefined ||
      current.source !== "mermaid" ||
      current.type !== "flowchart"
    ) {
      return null;
    }
    return getDiagramSource(current.slug);
  });

  /*
   * Force the query cache entry to miss and notify its consumers. The source
   * memo tracks that entry, so it re-reads and the Loading boundary shows the
   * in-flight state again; a bare refresh would keep the cached result.
   */
  const retry = (): void => {
    revalidate(getDiagramSource.keyFor(props.slug));
  };

  const goHome = (): void => {
    navigate("/");
  };

  return (
    <Show when={entry()} fallback={<ReaderNotFound onBack={goHome} />}>
      {(current) => (
        <Switch
          fallback={<UnsupportedReader entry={current()} />}
        >
          <Match
            when={
              current().source === "mermaid" && current().type === "flowchart"
            }
          >
            <Loading fallback={<ReaderLoading entry={current()} />}>
              <Show when={source()}>
                {(view) => (
                  <SourceOutcome
                    entry={current()}
                    view={view()}
                    onRetry={retry}
                    onBack={goHome}
                  />
                )}
              </Show>
            </Loading>
          </Match>
        </Switch>
      )}
    </Show>
  );
}
