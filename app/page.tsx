import { Game, NewGameButton } from "~/components/game";
import { Rules } from "~/components/game/rules";

export default function Home() {
  return (
    <div className="flex flex-col items-center p-4">
      <Game />
      <div className="mt-8 w-82 max-w-full">
        <NewGameButton />
        <Rules />
      </div>
    </div>
  );
}
