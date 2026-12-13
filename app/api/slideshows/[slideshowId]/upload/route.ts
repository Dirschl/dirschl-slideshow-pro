import {
  canAccessShow,
  createSlideAtPosition,
  createTrack,
  nextSlidePosition
} from "@/lib/slideshow-store";
import { processUploadedAsset } from "@/lib/media-pipeline";
import { requireSessionUser } from "@/lib/route-auth";

export const runtime = "nodejs";

type RouteContext = {
  params: {
    slideshowId: string;
  };
};

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, concurrency) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function POST(req: Request, context: RouteContext) {
  try {
    const auth = await requireSessionUser(req);
    if (!auth.ok) return auth.response;

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch (error) {
      const message = error instanceof Error ? error.message : "invalid multipart body";
      return new Response(`Upload parsing failed: ${message}`, { status: 400 });
    }

    const target = String(formData.get("target") || "slide");
    const title = String(formData.get("title") || "");
    const slideType = String(formData.get("slideType") || "AUTO");
    const importMode = String(formData.get("importMode") || "full");
    const fast = importMode === "fast";

    const firstFile = formData.get("file");
    const multiFiles = formData.getAll("files").filter((item): item is File => item instanceof File);
    const files = multiFiles.length ? multiFiles : firstFile instanceof File ? [firstFile] : [];

    if (!files.length) {
      return new Response("file is required", { status: 400 });
    }

    const emptyFile = files.find((file) => file.size <= 0);
    if (emptyFile) {
      return new Response(`Empty file not allowed: ${emptyFile.name || "unnamed"}`, { status: 400 });
    }

    const allowed = await canAccessShow(context.params.slideshowId, auth.session.user.id, false);
    if (!allowed) {
      return new Response("Not allowed", { status: 403 });
    }
    const approvalStatus = "APPROVED";
    const approver = auth.session.user.id;

    const createdSlides: Array<{ id: string }> = [];
    const createdTracks: unknown[] = [];

    if (target === "track") {
      for (const file of files) {
        try {
          const processed = await processUploadedAsset({
            showId: context.params.slideshowId,
            file,
            fast
          });
          const fallbackTitle = processed.audioTitle || processed.originalFilename;
          const track = await createTrack(context.params.slideshowId, {
            title: title || fallbackTitle,
            artist: processed.audioArtist || undefined,
            originalFilename: processed.originalFilename,
            originalUrl: processed.originalUrl,
            local4kUrl: processed.local4kUrl,
            webFhdUrl: processed.webFhdUrl,
            coverUrl: processed.audioCoverUrl || null,
            coverThumbUrl: processed.audioCoverThumbUrl || null,
            approvalStatus,
            uploadedBy: auth.session.user.id,
            approvedBy: approver,
            approvedAt: new Date().toISOString()
          });
          createdTracks.push(track);
        } catch (error) {
          const message = error instanceof Error ? error.message : "unknown file processing error";
          return new Response(`Upload failed for "${file.name || "unnamed"}": ${message}`, { status: 500 });
        }
      }
    } else {
      // Reserve consecutive positions once — avoids MAX(position) per file.
      let nextPosition = await nextSlidePosition(context.params.slideshowId);
      const positionByIndex = files.map((_, index) => nextPosition + index);
      nextPosition += files.length;

      const outcomes = await mapPool(files, fast ? 3 : 1, async (file, index) => {
        const processed = await processUploadedAsset({
          showId: context.params.slideshowId,
          file,
          fast
        });

        const mappedType =
          slideType === "IMAGE" || slideType === "VIDEO" || slideType === "TEXT" || slideType === "REDIRECT"
            ? slideType
            : processed.kind === "VIDEO"
              ? "VIDEO"
              : "IMAGE";

        const slide = await createSlideAtPosition(context.params.slideshowId, positionByIndex[index], {
          type: mappedType,
          originalFileName: processed.originalFilename,
          subtitleMode: mappedType === "VIDEO" ? "NONE" : "FILENAME",
          useFileNameSubtitle: mappedType !== "VIDEO",
          posterUrl: processed.posterUrl,
          asset: {
            originalFilename: processed.originalFilename,
            originalUrl: processed.originalUrl,
            local4kUrl: processed.local4kUrl,
            webFhdUrl: processed.webFhdUrl,
            thumb240Url: processed.thumb240Url
          },
          approvalStatus,
          uploadedBy: auth.session.user.id,
          approvedBy: approver,
          approvedAt: new Date().toISOString()
        });

        return { id: slide.id };
      });

      createdSlides.push(...outcomes);
    }

    return Response.json({
      ok: true,
      createdSlides,
      createdTracks,
      uploaded: files.length,
      importMode: fast ? "fast" : "full"
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "unexpected upload error";
    return new Response(`Upload failed: ${message}`, { status: 500 });
  }
}
