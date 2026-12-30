import type { ApiContext } from "../../../../../../src/router/api-route";

export const GET = ({ params }: ApiContext) => ({ path: params.path });
