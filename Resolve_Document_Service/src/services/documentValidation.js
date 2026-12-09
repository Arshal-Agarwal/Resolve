const { z } = require("zod");

const resourceTypes = ["document", "case", "case_task", "workflow_task", "workflow", "approval"];
const uuid = z.string().uuid();

const associationSchema = z.object({
    resourceType: z.enum(resourceTypes),
    resourceId: uuid,
    description: z.string().max(1000).optional()
}).strict();

const libraryQuerySchema = z.object({
    page: z.coerce.number().int().min(0).max(1000000).default(0),
    size: z.coerce.number().int().min(1).max(100).default(20),
    resourceType: z.enum(resourceTypes).optional(),
    resourceId: uuid.optional(),
    q: z.string().trim().max(200).optional(),
    scanStatus: z.enum(["PENDING", "SCANNING", "CLEAN", "INFECTED", "FAILED"]).optional(),
    includeArchived: z.enum(["true", "false"]).default("false").transform((value) => value === "true")
}).strict().refine(
    (query) => Boolean(query.resourceType) === Boolean(query.resourceId),
    { path: ["resourceId"], message: "resourceType and resourceId must be supplied together" }
);

function parseAssociation(input) {
    return associationSchema.safeParse(input);
}

function parseLibraryQuery(input) {
    return libraryQuerySchema.safeParse(input);
}

module.exports = { parseAssociation, parseLibraryQuery, resourceTypes };
