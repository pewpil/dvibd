import { createSignal } from "solid-js";
import style from "../styles/components/Counter.module.css";

export default function Counter() {
  const [count, setCount] = createSignal(0);

  return (
    <button
      id={style.counter}
      onClick={() => setCount(count() + 1)}
      type="button"
    >
      Clicks: {count()}
    </button>
  );
}
