import { clsx } from "clsx";

interface RecipeStoryNoteProps {
  story: string;
  author?: string;
  className?: string;
}

function RecipeStoryNote({ story, author, className }: RecipeStoryNoteProps) {
  return (
    <div className={clsx("story-note", className)}>
      <p className="max-w-5xl whitespace-pre-wrap break-words">{story}</p>
      {author && (
        <p
          className="mt-2 text-sm opacity-70"
          style={{ fontFamily: "var(--font-hand)" }}
        >
          — {author}
        </p>
      )}
    </div>
  );
}

export { RecipeStoryNote };
export type { RecipeStoryNoteProps };
