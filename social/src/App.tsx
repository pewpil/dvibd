import { Title } from "@solidjs/meta";
import { Loading } from "solid-js";
import { env } from "virtual:solid-env/client";
import { paths, Router } from "./router";
import style from "./styles/components/App.module.css";
import "./app.css";

export default function App() {
  return (
    <div id={style.app}>
      <Router>
        {(props) => (
          <div id={style.shell}>
            <Title>{env.VITE_APP_NAME}</Title>
            <nav id={style.siteNav} aria-label="Primary">
              <a href={paths()}>{env.VITE_APP_NAME}</a>
            </nav>
            <Loading
              fallback={<main id={style.loading}>Loading {env.VITE_APP_NAME}.</main>}
            >
              {props.children}
            </Loading>
          </div>
        )}
      </Router>
    </div>
  );
}
