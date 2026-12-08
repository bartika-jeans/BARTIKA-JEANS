import type { StoreVideo } from "@/lib/storefront/videos";

/**
 * Videos the owner uploaded. Rendered as plain <video> elements with a poster frame: if a file
 * fails to load the box stays black and the rest of the page is unaffected, which is why nothing
 * here depends on the video being reachable.
 */
export function StoreVideos({ videos, title }: { videos: StoreVideo[]; title: string }) {
  if (!videos.length) return null;
  return (
    <section className="mx-auto mt-10 max-w-6xl px-4">
      <h2 className="text-xl font-black text-emerald-950">{title}</h2>
      {/* One video used to sit alone in the first column of a three-column grid, which left two
          empty columns and pushed the picture to one edge. The row is centred now, and the video
          keeps its own aspect ratio instead of being cropped into a fixed 4:5 box. */}
      <div className="mt-4 flex flex-wrap justify-center gap-4">
        {videos.map((video) => (
          <figure
            key={video.id}
            className="w-full overflow-hidden rounded-2xl border border-[var(--bartika-line)] bg-white shadow-sm sm:w-[calc(50%-0.5rem)] lg:w-[calc(33.333%-0.75rem)]"
          >
            <video
              src={video.videoUrl}
              poster={video.posterUrl || undefined}
              controls
              playsInline
              preload="metadata"
              className="max-h-[70vh] w-full bg-black object-contain"
            />
            <figcaption className="p-3 text-sm font-bold text-emerald-950">{video.title}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
