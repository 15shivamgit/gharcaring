import { describe, expect, it } from "vitest";
import { applicationMissing, hasPayoutDetails, isEditable, partnerPath, requiredDocuments, resumeStep, stepNumber, type ApplicationState } from "./application";
import { mechanicProfileInput, reviewMechanicInput, setMechanicStatusInput } from "@/lib/validation/mechanic";

const complete: ApplicationState = {
  fullName: "Suresh Paswan",
  experienceYears: 0,
  baseCity: "Begusarai",
  languages: ["hi"],
  idKind: "masked_aadhaar",
  skillCount: 1,
  documents: [
    { docType: "id_front", status: "pending" },
    { docType: "id_back", status: "accepted" },
    { docType: "selfie", status: "pending" },
  ],
};

describe("applicationMissing (P3-T01)", () => {
  it("nothing missing for a complete application (0 years of experience is an answer)", () => {
    expect(applicationMissing(complete)).toEqual([]);
  });

  it("names every missing item in wizard order; a rejected document counts as missing", () => {
    expect(
      applicationMissing({ ...complete, fullName: " ", experienceYears: null, skillCount: 0, documents: [{ docType: "id_back", status: "rejected" }] }),
    ).toEqual(["name", "experience", "selfie", "skills", "id_front", "id_back"]);
  });

  it("PAN needs no back photo; no ID kind yet asks for both sides", () => {
    expect(requiredDocuments("pan")).toEqual(["id_front", "selfie"]);
    expect(applicationMissing({ ...complete, idKind: "pan", documents: complete.documents.filter((d) => d.docType !== "id_back") })).toEqual([]);
    expect(applicationMissing({ ...complete, idKind: null })).toEqual(["idKind"]);
  });

  it("resumes at the first step with something missing, then payout (unless saved), then review", () => {
    expect(resumeStep(["name", "skills"], false)).toBe("personal");
    expect(resumeStep(["selfie"], true)).toBe("personal");
    expect(resumeStep(["baseCity", "id_front"], false)).toBe("skills");
    expect(resumeStep(["idKind"], true)).toBe("documents");
    expect(resumeStep(["id_back"], true)).toBe("documents");
    expect(resumeStep([], false)).toBe("payout");
    expect(resumeStep([], true)).toBe("review");
    expect(stepNumber("skills")).toBe(2);
  });

  it("payout details: a UPI ID or a bank account", () => {
    expect(hasPayoutDetails({ upiId: null, bankAccountNumberLast4: null })).toBe(false);
    expect(hasPayoutDetails({ upiId: "ramesh@okaxis", bankAccountNumberLast4: null })).toBe(true);
    expect(hasPayoutDetails({ upiId: null, bankAccountNumberLast4: "1234" })).toBe(true);
  });

  it("routes each status to its screen (P3-T04)", () => {
    expect(partnerPath("draft", "hi")).toBe("/hi/partner/onboarding");
    expect(partnerPath("pending_review", "en")).toBe("/en/partner/status");
    expect(partnerPath("rejected", "en")).toBe("/en/partner/status");
    expect(partnerPath("suspended", "en")).toBe("/en/partner/status");
    expect(partnerPath("approved", "en")).toBe("/en/partner");
  });

  it("editable only as draft or rejected", () => {
    expect(["draft", "pending_review", "approved", "rejected", "suspended"].filter((s) => isEditable(s as never))).toEqual(["draft", "rejected"]);
  });
});

describe("mechanic input schemas", () => {
  it("profile is a strict allow-list and fills in no defaults", () => {
    expect(mechanicProfileInput.parse({ experienceYears: 4 })).toEqual({ experienceYears: 4 });
    expect(mechanicProfileInput.safeParse({ status: "approved" }).success).toBe(false);
    expect(mechanicProfileInput.safeParse({ serviceRadiusKm: 25 }).success).toBe(false);
    expect(mechanicProfileInput.safeParse({ serviceRadiusKm: 2 }).success).toBe(false);
    expect(mechanicProfileInput.safeParse({ languages: [] }).success).toBe(false);
    expect(mechanicProfileInput.safeParse({ languages: ["fr"] }).success).toBe(false);
    expect(mechanicProfileInput.safeParse({ idKind: "aadhaar" }).success).toBe(false);
  });

  it("review: reject needs a reason; status: suspend needs a reason, only suspended/approved", () => {
    expect(reviewMechanicInput.safeParse({ approve: true }).success).toBe(true);
    expect(reviewMechanicInput.safeParse({ approve: false }).success).toBe(false);
    expect(reviewMechanicInput.safeParse({ approve: false, reason: "bad" }).success).toBe(false); // < 5 chars
    expect(reviewMechanicInput.safeParse({ approve: false, reason: "Photo is blurred", rejectDocs: ["selfie"] }).success).toBe(true);
    expect(setMechanicStatusInput.safeParse({ status: "suspended" }).success).toBe(false);
    expect(setMechanicStatusInput.safeParse({ status: "approved" }).success).toBe(true);
    expect(setMechanicStatusInput.safeParse({ status: "draft" }).success).toBe(false);
  });
});
