/** One section of Settings, at `/settings/<path>`. */
export interface Section {
  /** Its route name, which the account menu and the guides link to. */
  readonly name: string;
  readonly path: string;
  readonly title: string;
  /** Shown to the owner alone: a member has no such section at all. */
  readonly ownerOnly: boolean;
}

export const account: Section = {
  name: "settings-account",
  path: "account",
  title: "Account",
  ownerOnly: false,
};
export const devices: Section = {
  name: "settings-devices",
  path: "devices",
  title: "Devices & connections",
  ownerOnly: false,
};
export const members: Section = {
  name: "settings-members",
  path: "members",
  title: "Members",
  ownerOnly: true,
};
export const developer: Section = {
  name: "settings-developer",
  path: "developer",
  title: "Developer",
  ownerOnly: false,
};

/** Every section, in the order of the list. `/settings` opens the first. */
export const all: ReadonlyArray<Section> = [account, devices, members, developer];
