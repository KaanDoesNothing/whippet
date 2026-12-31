/** Where the site keeps uploads: outside `public`, under the ignored `.whippet/` folder, served by app/api/avatars. */
import { join } from "node:path";
import { diskUploads } from "whippet-lang/forms";

export const uploads = diskUploads(join(import.meta.dir, "../.whippet/uploads"));
