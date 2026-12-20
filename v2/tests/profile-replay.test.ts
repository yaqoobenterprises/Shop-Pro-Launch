import { expect, it } from "vitest";
import { fixture, rpc, uid } from "./fixture";
import { signIn } from "./setup";
it("profile replay returns the first result without overwriting later changes, and scopes keys to users", async () => {
  const f = await fixture();
  try {
    const op_id = uid(),
      draft = { op_id, name: "First profile", photo_path: "first.png" };
    const first = await rpc(f.db, "save_profile", draft);
    const changed = await rpc(f.db, "save_profile", {
      op_id: uid(),
      name: "New profile",
      photo_path: "new.png",
    });
    expect(await rpc(f.db, "save_profile", draft)).toEqual(first);
    expect(
      (
        await f.db.query(
          "select name,photo_path from public.profiles where user_id=$1",
          [f.userA],
        )
      ).rows,
    ).toEqual([{ name: "New profile", photo_path: "new.png" }]);
    await expect(
      rpc(f.db, "save_profile", { ...draft, name: "Different" }),
    ).rejects.toMatchObject({
      hint: "idempotency",
      message: "This request was already used",
    });
    await expect(
      f.db.query("select * from private.profile_requests"),
    ).rejects.toMatchObject({ code: "42501" });
    await signIn(f.db, f.userB);
    const other = await rpc(f.db, "save_profile", { ...draft, name: "User B" });
    expect(other.user_id).toBe(f.userB);
    await signIn(f.db, f.userA);
    expect(await rpc(f.db, "save_profile", draft)).toEqual(first);
    expect(changed.user_id).toBe(f.userA);
  } finally {
    await f.db.close();
  }
});
