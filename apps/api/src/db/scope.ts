// Scope of the authenticated actor. Admin reads and changes rows of all
// owners. Every other role reads and changes only its own rows.
export type OwnerScope = {
  userId: string;
  allOwners: boolean;
};
