import { Game } from "~/components/game";
import { Rules } from "~/components/game/rules";

export default function Home() {
  return (
    <div className="flex flex-col items-center p-4">
      <Game />
      <details className="mt-8 w-82 max-w-full">
        <summary className="cursor-pointer text-sm font-medium uppercase">How to Play</summary>
        <Rules />
      </details>
    </div>
  );
}
