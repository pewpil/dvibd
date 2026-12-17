import type { JSX } from "@solidjs/web";
import { Loading } from "solid-js";
import { Router } from "./router";
import style from "./styles/components/App.module.css";
import "./app.css";

export default function App(): JSX.Element {
  return (
    <div id={style.app}>
      <Router>
        {(props) => (
          <div id={style.shell}>
            <Loading fallback={<main id={style.loading}>Loading diagram.</main>}>
              {props.children}
            </Loading>
          </div>
        )}
      </Router>
    </div>
  );
}
