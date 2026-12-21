import type { JSX } from "@solidjs/web";
import { Title } from "@solidjs/meta";
import { revalidate, useNavigate } from "@solidjs/router";
import {
  createEffect,
  createMemo,
  createSignal,
  Loading,
  Match,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import { DIAGRAMS, isReadableEntry, type DiagramEntry } from "../data/diagrams";
import {
  getDiagramSource,
  type DiagramSourceView,
} from "../server/diagramSource";
import {
  isArchitectureEmpty,
  layoutArchitecture,
} from "../lib/architecture/layout";
import { DEFAULT_ARCHITECTURE_METRICS } from "../lib/architecture/metrics";
import { parseMermaidArchitecture } from "../lib/architecture/parse-mermaid";
import type {
  ArchitectureIssue,
  ArchitectureLayout,
  ArchitectureParseResult,
} from "../lib/architecture/types";
import { isErEmpty, layoutEr } from "../lib/er/layout";
import { DEFAULT_ER_METRICS } from "../lib/er/metrics";
import { parseMermaidEr } from "../lib/er/parse-mermaid";
import type {
  ErIssue,
  ErLayout,
  ErParseResult,
} from "../lib/er/types";
import { layoutFlowchart } from "../lib/flowchart/layout";
import { DEFAULT_FLOW_METRICS } from "../lib/flowchart/metrics";
import { parseMermaidFlowchart } from "../lib/flowchart/parse-mermaid";
import type {
  FlowIssue,
  FlowLayout,
  FlowParseResult,
} from "../lib/flowchart/types";
import { layoutSequence } from "../lib/sequence/layout";
import { DEFAULT_SEQUENCE_METRICS } from "../lib/sequence/metrics";
import { parseMermaidSequence } from "../lib/sequence/parse-mermaid";
import type {
  SequenceIssue,
  SequenceLayout,
  SequenceParseResult,
} from "../lib/sequence/types";
import { layoutState } from "../lib/state/layout";
import type { StateLayout } from "../lib/state/layout";
import { DEFAULT_STATE_METRICS } from "../lib/state/metrics";
import { parseMermaidState } from "../lib/state/parse-mermaid";
import type {
  StateIssue,
  StateParseResult,
} from "../lib/state/types";
import {
  architectureSelectionBox,
  erSelectionBox,
  flowSelectionBox,
  sequenceSelectionBox,
  stateSelectionBox,
} from "../lib/navigation/boxes";
import { fromArchitectureDocument } from "../lib/navigation/architecture";
import { fromErDocument } from "../lib/navigation/er";
import { fromFlowDocument } from "../lib/navigation/flow";
import { fromSequenceDocument } from "../lib/navigation/sequence";
import { fromStateDocument } from "../lib/navigation/state";
import {
  type GraphBox,
  type GraphSelection,
  type GraphViewEdge,
  type GraphViewNode,
  type GraphViewModel,
} from "../lib/navigation/types";
import ArchitectureView from "./ArchitectureView";
import DiagramCanvas from "./DiagramCanvas";
import ErView from "./ErView";
import FlowchartView from "./FlowchartView";
import GraphNavigation from "./GraphNavigation";
import NavigationDrawer, {
  NAVIGATION_DRAWER_ID,
  NAVIGATION_PREFIX,
} from "./NavigationDrawer";
import ReaderHeader from "./ReaderHeader";
import SequenceView from "./SequenceView";
import SourceView, { SOURCE_REGION_ID } from "./SourceView";
import StatePanel from "./StatePanel";
import StateView from "./StateView";
import { useGraphSelection } from "./useGraphSelection";
import {
  MIN_ASIDE_WIDTH,
  useResizableAside,
} from "./useResizableAside";
import style from "../styles/components/DiagramReader.module.css";

export interface DiagramReaderProps {
  slug: string;
}

type ReaderOutcome =
  | { readonly kind: "ok"; readonly source: string }
  | { readonly kind: "missing" }
  | { readonly kind: "read-error" }
  | { readonly kind: "not-found" };

/** Empty-state copy a renderer supplies when its document draws nothing. */
interface EmptyStateCopy {
  readonly title: string;
  readonly body: string;
}

/**
 * One parsed and laid-out Mermaid graph. `renderContent` builds the renderer's
 * SVG on demand, so the reader stays generic over flowchart, architecture,
 * sequence, state, ER, and later renderers instead of branching on the type in
 * its JSX.
 */
interface GraphRender {
  readonly title: string;
  readonly width: number;
  readonly height: number;
  /** Noun for the canvas accessible name, e.g. "Flowchart". */
  readonly canvasNoun: string;
  /** Non-null when the document parsed but has nothing to draw. */
  readonly emptyState: EmptyStateCopy | null;
  /** The shared Navigation model, or null for renderers without a panel. */
  readonly navigation: GraphViewModel | null;
  /** Bounding box of a selection, for panel-originated centring. */
  readonly boxOf: (selection: GraphSelection) => GraphBox | null;
  /**
   * Builds the renderer. `selection` is an accessor handed to the renderer as a
   * reactive value prop, so a selection change updates attributes without
   * recreating the SVG.
   */
  readonly renderContent: (selection: () => GraphSelection) => JSX.Element;
}

const MIN_ZOOM: number = 0.5;
const MAX_ZOOM: number = 2;
const ZOOM_STEP_PERCENT: number = 25;

const RENDER_ERROR_TITLE: string = "Could not render this diagram";
const RENDER_ERROR_BODY: string =
  "The diagram source could not be parsed. Check the Mermaid syntax and try again.";

/** Map the typed server result to the reader's designed states. */
function outcomeOf(view: DiagramSourceView): ReaderOutcome {
  switch (view.status) {
    case "ok":
      return { kind: "ok", source: view.source };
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

function sourcePathFor(entry: DiagramEntry): string {
  return `docs/diagrams/mermaid/src/${entry.slug}.mmd`;
}

/**
 * Parse and lay out one Mermaid source by catalog type. Returns null when the
 * source is unusable, which the reader shows as its Render error state. A
 * warning-only parse still renders.
 */
function parseGraph(entry: DiagramEntry, source: string): GraphRender | null {
  switch (entry.type) {
    case "flowchart": {
      const result: FlowParseResult = parseMermaidFlowchart(source);
      if (result.document === null) {
        return null;
      }
      const failed: boolean = result.issues.some(
        (issue: FlowIssue): boolean => issue.severity === "error",
      );
      if (failed) {
        return null;
      }
      const layout: FlowLayout = layoutFlowchart(
        result.document,
        DEFAULT_FLOW_METRICS,
      );
      const title: string = result.document.title ?? entry.title;
      return {
        title,
        width: layout.width,
        height: layout.height,
        canvasNoun: "Flowchart",
        emptyState: null,
        navigation: fromFlowDocument(result.document),
        boxOf: (selection: GraphSelection): GraphBox | null =>
          flowSelectionBox(layout, selection),
        renderContent: (selection: () => GraphSelection): JSX.Element => (
          <FlowchartView
            layout={layout}
            title={title}
            slug={entry.slug}
            selection={selection()}
          />
        ),
      };
    }
    case "architecture-beta": {
      const result: ArchitectureParseResult = parseMermaidArchitecture(source);
      if (result.document === null) {
        return null;
      }
      const failed: boolean = result.issues.some(
        (issue: ArchitectureIssue): boolean => issue.severity === "error",
      );
      if (failed) {
        return null;
      }
      const layout: ArchitectureLayout = layoutArchitecture(
        result.document,
        DEFAULT_ARCHITECTURE_METRICS,
      );
      const title: string = result.document.title ?? entry.title;
      const empty: boolean = isArchitectureEmpty(layout);
      return {
        title,
        width: layout.width,
        height: layout.height,
        canvasNoun: "Architecture diagram",
        emptyState: empty
          ? {
              title: "Nothing to draw",
              body: "This architecture diagram has no groups or services yet.",
            }
          : null,
        navigation: fromArchitectureDocument(result.document),
        boxOf: (selection: GraphSelection): GraphBox | null =>
          architectureSelectionBox(layout, selection),
        renderContent: (selection: () => GraphSelection): JSX.Element => (
          <ArchitectureView
            layout={layout}
            title={title}
            slug={entry.slug}
            selection={selection()}
          />
        ),
      };
    }
    case "sequenceDiagram": {
      const result: SequenceParseResult = parseMermaidSequence(source);
      if (result.document === null) {
        return null;
      }
      const failed: boolean = result.issues.some(
        (issue: SequenceIssue): boolean => issue.severity === "error",
      );
      if (failed) {
        return null;
      }
      const layout: SequenceLayout = layoutSequence(
        result.document,
        DEFAULT_SEQUENCE_METRICS,
      );
      const title: string = result.document.title ?? entry.title;
      /*
       * No Empty copy is designed for a valid sequence with no participants or
       * rows, so it renders its minimum canvas; the Navigation panel still
       * lists whatever the model contains.
       */
      return {
        title,
        width: layout.width,
        height: layout.height,
        canvasNoun: "Sequence diagram",
        emptyState: null,
        navigation: fromSequenceDocument(result.document),
        boxOf: (selection: GraphSelection): GraphBox | null =>
          sequenceSelectionBox(layout, selection),
        renderContent: (selection: () => GraphSelection): JSX.Element => (
          <SequenceView
            layout={layout}
            title={title}
            slug={entry.slug}
            selection={selection()}
          />
        ),
      };
    }
    case "stateDiagram-v2": {
      const result: StateParseResult = parseMermaidState(source);
      if (result.document === null) {
        return null;
      }
      const failed: boolean = result.issues.some(
        (issue: StateIssue): boolean => issue.severity === "error",
      );
      if (failed) {
        return null;
      }
      const layout: StateLayout = layoutState(
        result.document,
        DEFAULT_STATE_METRICS,
      );
      const title: string = result.document.title ?? entry.title;
      /*
       * No Empty copy is designed for a valid state document with no states,
       * so it renders the layout's minimum canvas instead of inventing one.
       */
      return {
        title,
        width: layout.width,
        height: layout.height,
        canvasNoun: "State diagram",
        emptyState: null,
        navigation: fromStateDocument(result.document),
        boxOf: (selection: GraphSelection): GraphBox | null =>
          stateSelectionBox(layout, selection),
        renderContent: (selection: () => GraphSelection): JSX.Element => (
          <StateView
            layout={layout}
            title={title}
            slug={entry.slug}
            selection={selection()}
          />
        ),
      };
    }
    case "erDiagram": {
      const result: ErParseResult = parseMermaidEr(source);
      if (result.document === null) {
        return null;
      }
      const failed: boolean = result.issues.some(
        (issue: ErIssue): boolean => issue.severity === "error",
      );
      if (failed) {
        return null;
      }
      const layout: ErLayout = layoutEr(result.document, DEFAULT_ER_METRICS);
      const title: string = result.document.title ?? entry.title;
      const empty: boolean = isErEmpty(layout);
      return {
        title,
        width: layout.width,
        height: layout.height,
        canvasNoun: "ER diagram",
        emptyState: empty
          ? {
              title: "No entities yet",
              body: "Entity blocks in this ER diagram will show up here.",
            }
          : null,
        navigation: fromErDocument(result.document),
        boxOf: (selection: GraphSelection): GraphBox | null =>
          erSelectionBox(layout, selection),
        renderContent: (selection: () => GraphSelection): JSX.Element => (
          <ErView
            layout={layout}
            title={title}
            slug={entry.slug}
            selection={selection()}
          />
        ),
      };
    }
    default:
      return null;
  }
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
          body="The reader cannot draw this diagram type yet. Open the gallery to read its Mermaid source."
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

interface MermaidGraphReaderProps {
  entry: DiagramEntry;
  source: string;
  onRetry: () => void;
}

/**
 * The shared Mermaid graph reader: parse, lay out, and draw one source with its
 * pan/zoom canvas, toolbar, source view, and empty state. Flowchart,
 * architecture, sequence, state, and ER only differ by the `parseGraph`
 * branch; later renderers add one branch each and reuse this whole surface.
 */
function MermaidGraphReader(props: MermaidGraphReaderProps): JSX.Element {
  const [zoom, setZoom] = createSignal<number>(1);
  const [sourceOpen, setSourceOpen] = createSignal<boolean>(false);
  const [navigationOpen, setNavigationOpen] = createSignal<boolean>(false);
  let viewport: HTMLDivElement | undefined;
  let sourceToggle: HTMLButtonElement | undefined;
  let navigationToggle: HTMLButtonElement | undefined;

  const graph = createMemo<GraphRender | null>(() =>
    parseGraph(props.entry, props.source),
  );

  const title = createMemo<string>(() => graph()?.title ?? props.entry.title);

  const navigation = createMemo<GraphViewModel | null>(
    () => graph()?.navigation ?? null,
  );

  const boxOf = (selection: GraphSelection): GraphBox | null =>
    graph()?.boxOf(selection) ?? null;

  const isValidSelection = (selection: GraphSelection): boolean => {
    const model: GraphViewModel | null = navigation();
    if (model === null) {
      return false;
    }
    if (selection.kind === "node") {
      return model.nodes.some(
        (node: GraphViewNode): boolean => node.id === selection.id,
      );
    }
    if (selection.kind === "edge") {
      return model.edges.some(
        (edge: GraphViewEdge): boolean => edge.id === selection.id,
      );
    }
    return true;
  };

  const {
    activeSelection,
    canGoBack,
    canGoForward,
    selectNode,
    selectEdge,
    clear,
    followConnectionNode,
    goBack,
    goForward,
    centerOn,
  } = useGraphSelection({
    viewport: () => viewport,
    zoom,
    boxOf,
    isValid: isValidSelection,
  });

  const {
    stageRef: navigationStageRef,
    releaseStage: releaseNavigationStage,
    width: navigationWidth,
    maxWidth: navigationMaxWidth,
    resizing: navigationResizing,
    onPointerDown: handleSeparatorPointerDown,
    onPointerMove: handleSeparatorPointerMove,
    onPointerUp: handleSeparatorPointerUp,
    onPointerCancel: handleSeparatorPointerCancel,
    onLostPointerCapture: handleSeparatorLostPointerCapture,
    onKeyDown: handleSeparatorKeyDown,
    reset: resetNavigationWidth,
  } = useResizableAside();

  // A new diagram starts with no selection, a closed drawer, and the default
  // aside width.
  createEffect(
    () => props.entry.slug,
    (): void => {
      clear();
      setNavigationOpen(false);
      resetNavigationWidth();
    },
  );

  // The drawer and the aside are not part of the source surface: the stage
  // unmounts, so release its observer and end any resize drag.
  createEffect(
    () => sourceOpen(),
    (open: boolean): void => {
      if (open) {
        setNavigationOpen(false);
        releaseNavigationStage();
      }
    },
  );

  const fitEnabled = (): boolean => {
    const current: GraphRender | null = graph();
    return !sourceOpen() && current !== null && current.emptyState === null;
  };

  const clampZoom = (value: number): number =>
    Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));

  const recenter = (scale: number): void => {
    const element: HTMLDivElement | undefined = viewport;
    const current: GraphRender | null = graph();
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
    const current: GraphRender | null = graph();
    if (
      element === undefined ||
      current === null ||
      current.emptyState !== null ||
      current.width <= 0 ||
      current.height <= 0
    ) {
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
    const current: GraphSelection = activeSelection();
    // The canvas remounts when the source closes; centre the kept selection.
    onSettled(() => centerOn(boxOf(current)));
  };

  const toggleSource = (): void => {
    if (sourceOpen()) {
      hideSource();
    } else {
      setSourceOpen(true);
    }
  };

  /** Panel-originated selection: select, then centre the target. */
  const activateNode = (id: string): void => {
    selectNode(id);
    centerOn(boxOf({ kind: "node", id }));
  };

  const activateEdge = (id: string): void => {
    selectEdge(id);
    centerOn(boxOf({ kind: "edge", id }));
  };

  /**
   * Connections-list activation is the one history-stacking source: select the
   * neighbour, then centre it.
   */
  const activateConnectionNode = (id: string): void => {
    followConnectionNode(id);
    centerOn(boxOf({ kind: "node", id }));
  };

  const restoreSelection = (restored: GraphSelection | null): void => {
    if (restored === null) {
      return;
    }
    centerOn(boxOf(restored));
  };

  const handleBack = (): void => {
    restoreSelection(goBack());
  };

  const handleForward = (): void => {
    restoreSelection(goForward());
  };

  const closeNavigation = (): void => {
    setNavigationOpen(false);
    navigationToggle?.focus();
  };

  const toggleNavigation = (): void => {
    if (navigationOpen()) {
      closeNavigation();
    } else {
      setNavigationOpen(true);
    }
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
          fitEnabled={fitEnabled()}
          onToggleSource={toggleSource}
          onFit={fit}
          sourceRegionId={SOURCE_REGION_ID}
          sourceButtonRef={(element: HTMLButtonElement) => {
            sourceToggle = element;
          }}
          navigationEnabled={navigation() !== null && !sourceOpen()}
          navigationOpen={navigationOpen()}
          onToggleNavigation={toggleNavigation}
          navigationRegionId={NAVIGATION_DRAWER_ID}
          navigationButtonRef={(element: HTMLButtonElement) => {
            navigationToggle = element;
          }}
        />
      }
    >
      <Switch>
        <Match when={sourceOpen()}>
          <SourceView
            source={props.source}
            fileName={`${props.entry.slug}.mmd`}
            title={title()}
            onHide={hideSource}
          />
        </Match>
        <Match when={graph()}>
          {(current) => (
            <div
              id={style.graphStage}
              ref={navigationStageRef}
              style={{
                "--navigation-panel-width": `${navigationWidth()}px`,
              }}
            >
              <Switch>
                <Match when={current().emptyState}>
                  {(copy) => (
                    <PanelSlot>
                      <StatePanel
                        tone="empty"
                        title={copy().title}
                        body={copy().body}
                      />
                    </PanelSlot>
                  )}
                </Match>
                <Match when={current().emptyState === null}>
                  <DiagramCanvas
                    width={current().width}
                    height={current().height}
                    canvasLabel={`${current().canvasNoun} canvas for ${title()}`}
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
                    onSelectNode={selectNode}
                    onSelectEdge={selectEdge}
                    onClearSelection={clear}
                  >
                    {current().renderContent(activeSelection)}
                  </DiagramCanvas>
                </Match>
              </Switch>
              <Show when={navigation()}>
                <div
                  id={style.asideResizeHandle}
                  class={{ [style.resizing]: navigationResizing() }}
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize navigation panel"
                  aria-valuemin={MIN_ASIDE_WIDTH}
                  aria-valuemax={navigationMaxWidth()}
                  aria-valuenow={Math.round(navigationWidth())}
                  tabindex="0"
                  onPointerDown={handleSeparatorPointerDown}
                  onPointerMove={handleSeparatorPointerMove}
                  onPointerUp={handleSeparatorPointerUp}
                  onPointerCancel={handleSeparatorPointerCancel}
                  onLostPointerCapture={handleSeparatorLostPointerCapture}
                  onKeyDown={handleSeparatorKeyDown}
                />
              </Show>
              <Show when={navigation()}>
                {(model) => (
                  <GraphNavigation
                    model={model()}
                    selection={activeSelection()}
                    idPrefix={`${NAVIGATION_PREFIX}-aside`}
                    variant="aside"
                    onActivateNode={activateNode}
                    onActivateEdge={activateEdge}
                    onActivateConnectionNode={activateConnectionNode}
                    canGoBack={canGoBack()}
                    canGoForward={canGoForward()}
                    onBack={handleBack}
                    onForward={handleForward}
                    onClear={clear}
                  />
                )}
              </Show>
            </div>
          )}
        </Match>
        <Match when={graph() === null}>
          <PanelSlot>
            <StatePanel
              tone="noMatches"
              title={RENDER_ERROR_TITLE}
              body={RENDER_ERROR_BODY}
              actionLabel="Try again"
              onAction={props.onRetry}
            />
          </PanelSlot>
        </Match>
      </Switch>
      <Show when={navigation()}>
        {(model) => (
          <NavigationDrawer
            open={navigationOpen()}
            model={model()}
            selection={activeSelection()}
            onActivateNode={activateNode}
            onActivateEdge={activateEdge}
            onActivateConnectionNode={activateConnectionNode}
            canGoBack={canGoBack()}
            canGoForward={canGoForward()}
            onBack={handleBack}
            onForward={handleForward}
            onClear={clear}
            onClose={closeNavigation}
          />
        )}
      </Show>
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
          <MermaidGraphReader
            entry={props.entry}
            source={ok().source}
            onRetry={props.onRetry}
          />
        )}
      </Match>
    </Switch>
  );
}

/**
 * The `/d/:slug` reader. The catalog decides the surface before any read:
 * unknown slugs are Not found, entries without a renderer are Unsupported
 * type, and only a readable Mermaid type calls `getDiagramSource`.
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
    if (current === undefined || !isReadableEntry(current)) {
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
        <Switch fallback={<UnsupportedReader entry={current()} />}>
          <Match when={isReadableEntry(current())}>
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
