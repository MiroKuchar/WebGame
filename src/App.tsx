import { useEffect } from 'react';
import { useActiveVillage, useGame } from './store/gameStore';
import { GameMenu } from './ui/components/GameMenu';
import { TopBar } from './ui/components/TopBar';
import { MainMenu } from './ui/screens/MainMenu';
import { MapView } from './ui/screens/MapView';
import { EndScreen } from './ui/screens/EndScreen';
import { ReportsView } from './ui/screens/ReportsView';
import { TribesView } from './ui/screens/TribesView';
import { WarlordView } from './ui/screens/WarlordView';
import { ChronicleView } from './ui/screens/ChronicleView';
import { VillageView } from './ui/screens/VillageView';
import { WikiOverlay } from './ui/wiki/WikiOverlay';
import { useClockTicker } from './ui/hooks/useClockTicker';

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

  useEffect(() => {
    void init();
  }, [init]);
  useClockTicker(!!village && !(outcome && !playOn));

  if (!ready) return null;
  if (outcome && !playOn)
    return (
      <>
        <EndScreen />
        <WikiOverlay />
      </>
    );
  if (!village)
    return (
      <>
        <MainMenu />
        <WikiOverlay />
        <Toast />
      </>
    );

  return (
    <div className="app">
      <TopBar village={village} />
      {view === 'village' && <VillageView village={village} />}
      {view === 'map' && <MapView village={village} />}
      {view === 'reports' && <ReportsView />}
      {view === 'tribes' && <TribesView village={village} />}
      {view === 'warlord' && <WarlordView />}
      {view === 'chronicle' && <ChronicleView />}
      {menuOpen && <GameMenu />}
      <WikiOverlay />
      <Toast />
    </div>
  );
}
