import { RecipeStoryNote } from "@/components/ui";

export function RecipeStory({
  story,
  jumpTarget,
}: {
  story: string | null | undefined;
  jumpTarget?: string;
}) {
  if (!story) return null;
  const text = story.trim();
  if (!text) return null;

  const isLong = text.length > 500 || text.split(/\r\n?|\n/).length > 8;

  return (
    <section aria-labelledby="recipe-story-heading" className="pt-5">
      <h2 id="recipe-story-heading" className="font-display text-xl font-bold text-green-deep">
        The story behind the recipe
      </h2>
      {isLong && jumpTarget && (
        <a href={`#${jumpTarget}`} className="inline-flex min-h-11 items-center text-sm font-bold text-green-deep underline underline-offset-4">
          Jump to recipe
        </a>
      )}
      <RecipeStoryNote story={story} className="mt-2" />
    </section>
  );
}
