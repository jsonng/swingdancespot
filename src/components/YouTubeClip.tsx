import { ExternalLink, Play } from "lucide-react";
import { useState } from "react";
import type { YouTubeVideo } from "../../shared/types";
import { youTubeEmbedUrl, youTubeThumbnail } from "../../shared/youtube";

/** Thumbnail first; the iframe (and YouTube's scripts) only load once tapped. */
export function YouTubeClip({ video }: { video: YouTubeVideo }) {
  const [playing, setPlaying] = useState(false);
  return (
    <figure className="overflow-hidden rounded-2xl border border-line bg-card" data-testid="youtube-clip">
      <div className="relative aspect-video bg-ink">
        {playing ? (
          <iframe
            src={youTubeEmbedUrl(video.videoId)}
            title={video.title}
            className="absolute inset-0 size-full"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
            data-testid="youtube-iframe"
          />
        ) : (
          <button
            type="button"
            onClick={() => setPlaying(true)}
            className="group absolute inset-0 size-full"
            aria-label={`Play video: ${video.title}`}
            data-testid="youtube-play"
          >
            <img
              src={youTubeThumbnail(video.videoId)}
              alt=""
              loading="lazy"
              className="size-full object-cover opacity-90 transition group-hover:scale-[1.02] group-hover:opacity-100"
            />
            <span className="absolute inset-0 bg-gradient-to-t from-ink/70 via-transparent to-transparent" />
            <span className="absolute left-1/2 top-1/2 grid size-14 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-ember text-white shadow-lg transition group-hover:scale-110">
              <Play className="ml-0.5 size-6 fill-current" />
            </span>
          </button>
        )}
      </div>
      <figcaption className="flex items-start gap-2 px-3 py-2.5">
        <span className="line-clamp-2 flex-1 text-[13px] font-medium leading-snug">{video.title}</span>
        <a
          href={video.url}
          target="_blank"
          rel="noreferrer"
          className="mt-0.5 shrink-0 text-ink-3 hover:text-ink"
          aria-label="Open on YouTube"
          title="Open on YouTube"
        >
          <ExternalLink className="size-3.5" />
        </a>
      </figcaption>
    </figure>
  );
}
