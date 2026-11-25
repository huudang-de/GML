import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";

function PlaceholderHome() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-background p-6">
      <div className="rounded-lg border bg-card p-6 shadow-sm">
        <h1 className="text-xl font-semibold text-secondary">
          Gỗ Minh Long — AI Business Assistant
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Frontend scaffold ready.
        </p>
      </div>
    </main>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<PlaceholderHome />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
