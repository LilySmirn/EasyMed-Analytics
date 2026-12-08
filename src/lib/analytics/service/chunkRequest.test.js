import assert from "node:assert/strict";
import test from "node:test";
import { analyticsChunkParamsFromSearchParams } from "./chunkRequestParams.js";

test("analyticsChunkParamsFromSearchParams reads groupBy, grain, context, priorities", () => {
    const params = new URLSearchParams({
        groupBy: "doctor",
        grain: "visit",
        priority: "K07,I11.9",
        priorityVisits: "v1,v2",
        responseKeys: "org1:1",
        contextNosology: "K07",
        contextDoctorId: "org1:1",
        branch: "organization1",
        dateFrom: "2026-10-01",
        dateTo: "2026-10-31",
    });

    const parsed = analyticsChunkParamsFromSearchParams(params);
    assert.equal(parsed.groupBy, "doctor");
    assert.equal(parsed.grain, "visit");
    assert.equal(parsed.priority, "K07,I11.9");
    assert.equal(parsed.priorityVisits, "v1,v2");
    assert.equal(parsed.responseKeys, "org1:1");
    assert.equal(parsed.contextNosology, "K07");
    assert.equal(parsed.contextDoctorId, "org1:1");
    assert.equal(parsed.branch, "organization1");
    assert.equal(parsed.dateFrom, "2026-10-01");
    assert.equal(parsed.dateTo, "2026-10-31");
});
