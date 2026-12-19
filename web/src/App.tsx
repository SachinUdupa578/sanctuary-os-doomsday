import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { SanctuaryProvider } from './context/SanctuaryContext';
import { Layout } from './components/Layout';
import { CommandOverviewPage } from './pages/CommandOverviewPage';
import { WorldSimulationPage } from './pages/WorldSimulationPage';
import { PredictiveIntelPage } from './pages/PredictiveIntelPage';
import { EvacuationSosPage } from './pages/EvacuationSosPage';
import { ShelterOpsPage } from './pages/ShelterOpsPage';
import { ResourceAllocationPage } from './pages/ResourceAllocationPage';
import { CrisisChaosPage } from './pages/CrisisChaosPage';
import { SystemHealthPage } from './pages/SystemHealthPage';

export const App: React.FC = () => {
  return (
    <BrowserRouter>
      <SanctuaryProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<CommandOverviewPage />} />
            <Route path="/simulation" element={<WorldSimulationPage />} />
            <Route path="/intelligence" element={<PredictiveIntelPage />} />
            <Route path="/evacuation" element={<EvacuationSosPage />} />
            <Route path="/shelters" element={<ShelterOpsPage />} />
            <Route path="/resources" element={<ResourceAllocationPage />} />
            <Route path="/chaos" element={<CrisisChaosPage />} />
            <Route path="/health" element={<SystemHealthPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      </SanctuaryProvider>
    </BrowserRouter>
  );
};

export default App;
