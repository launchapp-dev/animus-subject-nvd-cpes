import { describe, expect, it } from "vitest";
import {
  cpeSubjectId,
  englishTitle,
  getPath,
  labelsFromCpe,
  listPath,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  parseCpeName,
  parseCpeSubjectId,
  priorityFromCpe,
  searchUrl,
  statusFromCpe,
  subjectFromCpe,
  toIso,
} from "./index";

const config = {
  apiUrl: "https://services.nvd.nist.gov/rest/json/cpes/2.0",
  searchUrl: "https://nvd.nist.gov/products/cpe/search/results",
  keyword: "openssl",
  limit: 5,
};

const cpe = {
  deprecated: false,
  cpeName: "cpe:2.3:a:openssl:openssl:3.0.0:*:*:*:*:*:*:*",
  cpeNameId: "12345678-90AB-CDEF-1234-567890ABCDEF",
  lastModified: "2022-02-02T13:51:58.427",
  created: "2021-09-07T15:30:00.000",
  titles: [{ lang: "en", title: "OpenSSL Project OpenSSL 3.0.0" }],
  refs: [{ ref: "https://www.openssl.org/", type: "Vendor" }],
};

describe("NVD CPE helpers", () => {
  it("builds API paths and subject ids", () => {
    expect(listPath(config)).toBe("?keywordSearch=openssl&resultsPerPage=5");
    expect(getPath("12345678-90ab-cdef-1234-567890abcdef")).toBe("?cpeNameId=12345678-90AB-CDEF-1234-567890ABCDEF");
    expect(cpeSubjectId(cpe)).toBe("nvd.cpe:12345678-90AB-CDEF-1234-567890ABCDEF");
    expect(parseCpeSubjectId("nvd.cpe:12345678-90ab-cdef-1234-567890abcdef")).toBe("12345678-90AB-CDEF-1234-567890ABCDEF");
  });

  it("parses CPE 2.3 names", () => {
    expect(parseCpeName(cpe.cpeName)).toMatchObject({
      part: "a",
      vendor: "openssl",
      product: "openssl",
      version: "3.0.0",
    });
  });

  it("maps CPE products to subjects", () => {
    const subject = subjectFromCpe(config, cpe);
    expect(subject.id).toBe("nvd.cpe:12345678-90AB-CDEF-1234-567890ABCDEF");
    expect(subject.kind).toBe("nvd.cpe");
    expect(subject.status).toBe("ready");
    expect(subject.native_status).toBe("active");
    expect(subject.assignee).toBe("openssl");
    expect(subject.custom?.vendor).toBe("openssl");
    expect(subject.custom?.product).toBe("openssl");
    expect(subject.custom?.version).toBe("3.0.0");
  });

  it("extracts titles, labels, URLs, statuses, and priorities", () => {
    expect(englishTitle(cpe)).toBe("OpenSSL Project OpenSSL 3.0.0");
    expect(nativeStatus(cpe)).toBe("active");
    expect(statusFromCpe(cpe)).toBe("ready");
    expect(priorityFromCpe(cpe)).toBe(3);
    expect(labelsFromCpe(cpe)).toEqual(["nvd", "cpe", "active", "part:application", "vendor:openssl", "product:openssl", "version:3.0.0"]);
    expect(searchUrl(config, cpe)).toContain("keyword=cpe%3A2.3%3Aa%3Aopenssl%3Aopenssl%3A3.0.0");
  });

  it("handles deprecated products", () => {
    const deprecated = { ...cpe, deprecated: true };
    expect(nativeStatus(deprecated)).toBe("deprecated");
    expect(statusFromCpe(deprecated)).toBe("cancelled");
    expect(priorityFromCpe(deprecated)).toBe(2);
  });

  it("filters by query and list params", () => {
    expect(matchesConfiguredFilters(config, cpe)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, query: "openssl" }, cpe)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, query: "postgres" }, cpe)).toBe(false);
    expect(matchesFilters(config, cpe, { status: ["ready"] })).toBe(true);
    expect(matchesFilters(config, cpe, { labels_all: ["vendor:openssl", "product:openssl"] })).toBe(true);
  });

  it("normalizes timestamps", () => {
    expect(toIso("2022-02-02T13:51:58.427")).toBe("2022-02-02T13:51:58.427Z");
    expect(toIso(undefined)).toBeUndefined();
  });
});
