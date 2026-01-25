import { Game } from "~/components/game";
import { NewGameButton } from "~/components/new-game";
import { Rules } from "~/components/rules";

type GamePageProps = {
  params: Promise<{
    id: string;
  }>;
};

export default async function GamePage({ params }: GamePageProps) {
  const { id } = await params;

  return (
    <div className="flex flex-col items-center p-4">
      <h1 className="mb-4 font-serif text-2xl font-medium uppercase">Garmish</h1>
      <Game gameId={id} />
      <div className="mt-8 w-98 max-w-full">
        <NewGameButton />
        <Rules />
      </div>
    </div>
  );
}
