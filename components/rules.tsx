"use client";

import { useState } from "react";
import { twMerge } from "tailwind-merge";

export function Rules() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className={twMerge(
          "hover:bg-foreground hover:text-background cursor-pointer py-0.5 text-sm uppercase",
          isOpen && "bg-foreground text-background",
        )}
      >
        How to Play
      </button>

      {isOpen && (
        <div className="mt-4 flex flex-col items-center">
          <div className="mb-6 w-md max-w-full space-y-4 text-sm">
            <section>
              <h2 className="mb-2 font-serif text-base font-bold uppercase">Goal</h2>
              <p>Be the first player to score all 3 of your tiles by landing the pawn on them.</p>
            </section>

            <section>
              <h2 className="mb-2 font-serif text-base font-bold uppercase">The Board</h2>
              <p className="mb-2">
                A 5×5 grid where edges wrap around (moving off the left brings you to the right,
                moving off the top brings you to the bottom).
              </p>
              <ul className="ml-4 space-y-1">
                <li>
                  <strong>The Pawn</strong> (black and white circle): Starts in the center
                </li>
                <li>
                  <strong>Tiles</strong> (red or purple colored squares): You and your opponent each
                  have 3 tiles equally distributed on the board to start
                </li>
              </ul>
            </section>

            <section>
              <h2 className="mb-2 font-serif text-base font-bold uppercase">Each Turn</h2>
              <p className="mb-2">Both players secretly choose ONE action:</p>
              <ol className="list-decimal space-y-1 pl-8">
                <li>
                  <strong>Vote to move the pawn:</strong> Pick a direction (Up, Down, Left, Right)
                </li>
                <li>
                  <strong>Move one of your tiles:</strong> Pick one tile and a direction (including
                  diagonals)
                </li>
              </ol>

              <p className="mt-3 mb-2">After both players choose, the actions resolve:</p>

              <div className="ml-4 space-y-2">
                <div>
                  <p className="font-medium">If both players voted for the pawn:</p>
                  <ul className="ml-4 space-y-1">
                    <li>
                      <strong>Same direction:</strong> Pawn moves 2 spaces that way
                    </li>
                    <li>
                      <strong>Opposite directions:</strong> Nothing moves (this is called a lockout)
                    </li>
                    <li>
                      <strong>Different directions:</strong> Pawn moves 1 space diagonally
                    </li>
                  </ul>
                </div>

                <div>
                  <p className="font-medium">If both players moved tiles:</p>
                  <ul className="ml-4 space-y-1">
                    <li>
                      <strong>Same destination:</strong> Lockout!
                    </li>
                    <li>
                      <strong>Different destinations:</strong> Both tiles move
                    </li>
                  </ul>
                </div>

                <div>
                  <p className="font-medium">If one voted, one moved:</p>
                  <ul className="ml-4 space-y-1">
                    <li>Pawn moves 1 space in the voted direction</li>
                    <li>Tile moves to its destination</li>
                  </ul>
                </div>
              </div>
            </section>

            <section>
              <h2 className="mb-2 font-serif text-base font-bold uppercase">Scoring</h2>
              <p>
                When the board resolves, if the pawn lands on a tile, that tile is scored and
                removed from the board. The cell now becomes &quot;dead&quot; - nothing can move
                there for the rest of the game.
              </p>
            </section>

            <section>
              <h2 className="mb-2 font-serif text-base font-bold uppercase">Lockouts</h2>
              <p>
                When a resolution conflict happens, the move you chose gets locked for you. You
                can&apos;t choose your locked moves again until the board successfully resolves.
                Lockouts stack up if you keep conflicting!
              </p>
            </section>

            <div className="overflow-hidden leading-2 whitespace-nowrap">
              ********************************************************************************************************************************************************************************************************
            </div>

            <section>
              <h2 className="mb-2 font-serif text-base font-bold uppercase">Appendix I</h2>
              <p>
                Garmish is in <b>experimental preview</b>. Soon, gameplay will involve two players
                simultaneously acting on separate devices. For testing purposes, players must
                currently go one at a time on a single device. You can pass it back and forth. No
                peaking!
              </p>
            </section>

            <div className="overflow-hidden leading-2 whitespace-nowrap">
              ********************************************************************************************************************************************************************************************************
            </div>

            <section>
              <h2 className="mb-2 font-serif text-base font-bold uppercase">Appendix II</h2>
              <p>
                Game mechanics are still in flux. While this is quite fun to play, it becomes less
                so when each player only has one tile left. Once you play long enough and have a
                sense of optimal moves, the end game leans too much towards stalemate. This will be
                fixed, though I&apos;m not yet sure how. Have an idea? Let me know!
              </p>
            </section>

            <div className="overflow-hidden leading-2 whitespace-nowrap">
              ********************************************************************************************************************************************************************************************************
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
