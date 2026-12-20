import "@fontsource-variable/fraunces/wght.css";
import "@fontsource-variable/fraunces/wght-italic.css";
import "@fontsource-variable/inter/wght.css";
import "leaflet/dist/leaflet.css";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { AdminPage } from "./admin/AdminPage";
import { ToastProvider } from "./components/Toasts";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ToastProvider>
      {/^\/admin\/?$/.test(window.location.pathname) ? <AdminPage /> : <App />}
    </ToastProvider>
  </StrictMode>,
);
