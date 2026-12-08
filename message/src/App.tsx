import { Loading } from "solid-js";
import { AuthProvider } from "./contexts/AuthContext";
import { ThemeProvider, useTheme } from "./contexts/ThemeContext";
import { Router } from "./router";
import "./app.css";
import type { JSX } from "@solidjs/web";

function Shell(): JSX.Element {
  const { theme, ready } = useTheme();
  return (
    <div id="app" data-theme={ready() ? theme() : undefined}>
      <Router>
        {(props) => (
          <Loading
            fallback={
              <main id="appLoading">
                <p>Loading message.</p>
              </main>
            }
          >
            {props.children}
          </Loading>
        )}
      </Router>
    </div>
  );
}

export default function App(): JSX.Element {
  return (
    <ThemeProvider initialTheme="light">
      <AuthProvider>
        <Shell />
      </AuthProvider>
    </ThemeProvider>
  );
}