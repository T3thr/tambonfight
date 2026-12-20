import type { RosterEntry } from "../../src/core/schema/roster";

/** Three plain bodies for kernel tests, with no abilities. */
export const fighters: RosterEntry[] = [
  {
    id: "lightweight",
    nameTh: "ตัวเบา",
    tags: ["species.animal", "trait.fast"],
    stats: {
      radius: 0.4,
      mass: 0.7,
      restitution: 0.8,
      cruiseSpeed: 3.8,
      maxHp: 90,
      contactDamage: { min: 5, max: 9 },
      contactCooldownTicks: 16,
    },
    abilities: [],
    primaryActiveId: null,
  },
  {
    id: "middleweight",
    nameTh: "ตัวกลาง",
    tags: ["species.human"],
    stats: {
      radius: 0.5,
      mass: 1.2,
      restitution: 0.4,
      cruiseSpeed: 3.5,
      maxHp: 110,
      contactDamage: { min: 6, max: 10 },
      contactCooldownTicks: 18,
    },
    abilities: [],
    primaryActiveId: null,
  },
  {
    id: "heavyweight",
    nameTh: "ตัวหนัก",
    tags: ["species.animal", "trait.heavy"],
    stats: {
      radius: 0.6,
      mass: 2.4,
      restitution: 0.15,
      cruiseSpeed: 3.2,
      maxHp: 140,
      contactDamage: { min: 7, max: 11 },
      contactCooldownTicks: 24,
    },
    abilities: [],
    primaryActiveId: null,
  },
];
