import { Title } from "@solidjs/meta";
import { Loading } from "solid-js";
import { env } from "virtual:solid-env/client";
import { AuthProvider } from "./contexts/AuthContext";
import { Router } from "./router";
import style from "./styles/components/App.module.css";
import "./app.css";

export default function App() {
  return (
    <AuthProvider>
      <div id={style.app}>
        <Router>
          {(props) => (
            <div id={style.shell}>
              <Title>{env.VITE_APP_NAME}</Title>
              <Loading
                fallback={
                  <main id={style.loading}>
                    Loading {env.VITE_APP_NAME}.
                  </main>
                }
              >
                {props.children}
              </Loading>
            </div>
          )}
        </Router>
      </div>
    </AuthProvider>
  );
}
