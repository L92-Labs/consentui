import { mountTCF } from "./tcf.js";
const $ = (id) => document.getElementById(id);
const vendor = {
  purposes: [1],
  legIntPurposes: [],
  flexiblePurposes: [],
  specialFeatures: [],
  features: [],
  specialPurposes: [],
  usesCookies: true,
  cookieMaxAgeSeconds: 86400,
};
export const example = {
  gvlSpecificationVersion: 3,
  tcfPolicyVersion: 5,
  vendorListVersion: 1,
  lastUpdated: "2026-12-01",
  purposes: {
    1: {
      id: 1,
      name: "Store information on your device",
      description: "Remember preferences in a cookie for one day.",
    },
    7: {
      id: 7,
      name: "Measure advertising performance",
      description: "Count how often readers see a campaign.",
    },
  },
  specialFeatures: {
    1: {
      id: 1,
      name: "Use precise location",
      description: "Use your device location to choose nearby offers.",
    },
  },
  features: {},
  specialPurposes: {},
  stacks: {},
  vendors: {
    1: { ...vendor, id: 1, name: "Example Press", legIntPurposes: [7] },
    2: { ...vendor, id: 2, name: "Example Maps", specialFeatures: [1] },
  },
};
let cmp;
async function start(custom) {
  try {
    $("error").textContent = "";
    if (cmp) return cmp.open();
    const list = custom ? JSON.parse(await $("gvl").files[0].text()) : example;
    const vendorIds = custom ? $("ids").value.split(",").map(Number) : [1, 2];
    cmp = await mountTCF({
      list,
      vendorIds,
      country: "FR",
      preview: true,
      onChoice: (c) => {
        $("result").textContent =
          "Partners allowed · " +
          c.vendorConsents.length +
          " / " +
          vendorIds.length +
          " · Purposes allowed · " +
          c.purposeConsents.length +
          " · Partner legitimate interests allowed · " +
          c.vendorLegitimateInterests.length +
          " · Special features allowed · " +
          c.specialFeatureOptins.length;
      },
    });
    $("customTCF").disabled = $("gvl").disabled = $("ids").disabled = true;
  } catch {
    $("error").textContent =
      "Check the GVL v3 file and active vendor IDs. Use policy version 5.";
  }
}
$("tryTCF").onclick = () => start(false);
$("customTCF").onclick = () => start(true);
