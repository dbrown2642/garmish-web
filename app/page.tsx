import { Game } from "~/components/game";
import { NewGameButton } from "~/components/new-game";
import { Rules } from "~/components/rules";

export default function Home() {
  return (
    <div className="flex flex-col items-center p-4">
      <h1 className="mb-4 font-serif text-2xl font-medium uppercase">Garmish</h1>
      <Game />
      <div className="mt-8 w-98 max-w-full">
        <NewGameButton />
        <Rules />
      </div>
    </div>
  );
}
