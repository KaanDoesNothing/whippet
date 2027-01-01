/**
 * Files attached to comments: checked by their bytes (never their names), stored under random keys outside
 * `public`, and served by app/api/files/[id].ts only to members of the issue's team.
 */
import { join } from "node:path";
import { t } from "elysia";
import { defineForm, diskUploads, upload } from "whippet-lang/forms";

export const uploads = diskUploads(join(import.meta.dir, "../data/uploads"));

export const attachmentForm = defineForm(
  t.Object({
    attachment: upload({
      maxSize: "4mb",
      types: ["image/png", "image/jpeg", "image/webp", "application/pdf", "text/plain"],
    }),
  }),
  { name: "attachment" },
);
