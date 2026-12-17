import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { useActiveVillage, useGame } from './store/gameStore';
import { TopBar } from './ui/components/TopBar';
import { MainMenu } from './ui/screens/MainMenu';
import { useClockTicker } from './ui/hooks/useClockTicker';
import { useWiki } from './wiki/store';
import { useDossier } from './ui/dossier/store';
import { AwayPanel, CatchUpOverlay, ClockToasts } from './ui/components/ClockOverlays';
import { useTabTitle } from './ui/clockInfo';

// Screens load on demand, so the main menu comes up fast; once it is up they are fetched in the background.
// A fetched screen renders directly: going through React.lazy every time would flash the fallback for a moment.
function screen<M, P extends object>(load: () => Promise<M>, pick: (m: M) => ComponentType<P>) {
  let loaded: ComponentType<P> | null = null;
  const Lazy = lazy(() => load().then((m) => ({ default: (loaded = pick(m)) })));
  const Screen = (props: P) => {
    const C = loaded ?? Lazy;
    return <C {...props} />;
  };
  Screen.preload = () =>
    load().then((m) => {
      loaded = pick(m);
    });
  return Screen;
}
const VillageView = screen(() => import('./ui/screens/VillageView'), (m) => m.VillageView);
const MapView = screen(() => import('./ui/screens/MapView'), (m) => m.MapView);
const ReportsView = screen(() => import('./ui/screens/ReportsView'), (m) => m.ReportsView);
const TribesView = screen(() => import('./ui/screens/TribesView'), (m) => m.TribesView);
const WarlordView = screen(() => import('./ui/screens/WarlordView'), (m) => m.WarlordView);
const ChronicleView = screen(() => import('./ui/screens/ChronicleView'), (m) => m.ChronicleView);
const GameMenu = screen(() => import('./ui/components/GameMenu'), (m) => m.GameMenu);
const EndScreen = screen(() => import('./ui/screens/EndScreen'), (m) => m.EndScreen);
const ObserverView = screen(() => import('./ui/screens/ObserverView'), (m) => m.ObserverView);
const WikiOverlay = screen(() => import('./ui/wiki/WikiOverlay'), (m) => m.WikiOverlay);
const DossierOverlay = screen(() => import('./ui/dossier/DossierOverlay'), (m) => m.DossierOverlay);
const SCREENS = [VillageView, MapView, ReportsView, TribesView, WarlordView, ChronicleView, GameMenu, EndScreen, ObserverView, WikiOverlay, DossierOverlay];

/** Fetches every screen once the browser is idle, so switching never waits on the network. */
function usePreload() {
  useEffect(() => {
    const go = () => SCREENS.forEach((s) => void s.preload());
    const ric = (window as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    const id = ric ? ric(go) : window.setTimeout(go, 600);
    return () => (ric ? (window as unknown as { cancelIdleCallback: (n: number) => void }).cancelIdleCallback(id) : clearTimeout(id));
  }, []);
}

/** The details window, mounted only while it shows something. */
function Dossier() {
  const open = useDossier((s) => s.current !== null);
  return open ? (
    <Suspense fallback={null}>
      <DossierOverlay />
    </Suspense>
  ) : null;
}

/** The wiki overlay, mounted only while it is open. */
function Wiki() {
  const open = useWiki((s) => s.open);
  return open ? (
    <Suspense fallback={null}>
      <WikiOverlay />
    </Suspense>
  ) : null;
}

function Toast() {
  const error = useGame((s) => s.error);
  const notice = useGame((s) => s.notice);
  const clearError = useGame((s) => s.clearError);
  useEffect(() => {
    if (!error && !notice) return;
    const t = setTimeout(clearError, 3000);
    return () => clearTimeout(t);
  }, [error, notice, clearError]);
  if (!error && !notice) return null;
  return (
    <div className={error ? 'toast' : 'toast notice'} onClick={clearError} role="status">
      {error ?? notice}
    </div>
  );
}

export default function App() {
  const ready = useGame((s) => s.ready);
  const init = useGame((s) => s.init);
  const view = useGame((s) => s.view);
  const village = useActiveVillage();
  const outcome = useGame((s) => s.game?.outcome);
  const playOn = useGame((s) => s.game?.playOn);
  const menuOpen = useGame((s) => s.menuOpen);
  const observer = useGame((s) => !!s.game?.observer);

  useEffect(() => {
    void init();
  }, [init]);
  // An observed world keeps going after a clan wins; a played one stops at its end screen.
  useClockTicker(observer || (!!village && !(outcome && !playOn)));
  usePreload();
  useTabTitle();

  if (!ready) return null;
  if (observer)
    return (
      <>
        <Suspense fallback={<main className="loading" />}>
          <ObserverView />
        </Suspense>
        <Dossier />
        <Wiki />
        <Toast />
        <ClockToasts />
      </>
    );
  if (outcome && !playOn)
    return (
      <Suspense fallback={null}>
        <EndScreen />
        <Wiki />
      </Suspense>
    );
  if (!village)
    return (
      <>
        <MainMenu />
        <Wiki />
        <Toast />
      </>
    );

  return (
    <div className="app">
      <TopBar village={village} />
      <Suspense fallback={<main className="loading" />}>
        {view === 'village' && <VillageView village={village} />}
        {view === 'map' && <MapView village={village} />}
        {view === 'reports' && <ReportsView />}
        {view === 'tribes' && <TribesView village={village} />}
        {view === 'warlord' && <WarlordView />}
        {view === 'chronicle' && <ChronicleView />}
      </Suspense>
      <Suspense fallback={null}>{menuOpen && <GameMenu />}</Suspense>
      <Dossier />
      <Wiki />
      <Toast />
      <ClockToasts />
      <AwayPanel />
      <CatchUpOverlay />
    </div>
  );
}
