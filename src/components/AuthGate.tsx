import React, { useState } from "react";
import { Database, LogIn, LogOut, Shield, User as UserIcon, X } from "lucide-react";
import type { User } from "firebase/auth";
import type { UserProfile } from "../types/platform";
import { isStaffRole } from "../types/platform";
import { savePrivateContact, seedCatalogAndVendorCosts } from "../services/platformStore";

interface AuthModalProps {
  user: User | null;
  profile: UserProfile | null;
  open: boolean;
  onClose: () => void;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onCatalogSeeded: () => Promise<void>;
  mode: "customer" | "internal";
  onModeChange: (m: "customer" | "internal") => void;
}

export const AccountModal: React.FC<AuthModalProps> = ({
  user,
  profile,
  open,
  onClose,
  onSignIn,
  onSignOut,
  onCatalogSeeded,
  mode,
  onModeChange,
}) => {
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const isStaff = profile ? isStaffRole(profile.role) : false;

  const handleSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setBusy(true);
    setStatus(null);
    try {
      await savePrivateContact(user.uid, {
        email: user.email || "",
        phone,
        city,
        address,
      });
      setStatus("Private contact details saved.");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Could not save details.");
    } finally {
      setBusy(false);
    }
  };

  const handleSeed = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const count = await seedCatalogAndVendorCosts();
      await onCatalogSeeded();
      setStatus(`Initialized ${count} catalog items and isolated vendor cost records in Firestore.`);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Could not initialize catalog.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/35 flex items-center justify-center p-4">
      <div className="bg-white border border-[#D8DBD6] w-full max-w-md p-5 space-y-4 shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-[#ECECE8] pb-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#1A1C1E]">
              ShopOne Account
            </h2>
            <p className="text-[11.5px] text-[#5F6368]">
              {user ? "Signed in with Google" : "Sign in to sync projects, orders, quotes & tickets"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#5F6368] hover:text-[#1A1C1E] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!user ? (
          <div className="space-y-3 py-2">
            <p className="text-[12px] text-[#4A4E53]">
              Guests can explore design editing and product browsing locally. Sign in with Google to save projects, quotations, orders, invoices, and support tickets to your private account.
            </p>
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="w-full flex items-center justify-center gap-2 bg-[#2F5D50] hover:bg-[#264C41] text-white text-[12.5px] font-medium py-2 px-4 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              Continue with Google
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2 border border-[#E2E4E1] bg-[#FAFAF8] p-2.5 text-[12px]">
              <div className="flex items-center gap-2 min-w-0">
                <UserIcon className="w-4 h-4 text-[#2F5D50] shrink-0" />
                <div className="min-w-0">
                  <div className="font-medium text-[#1A1C1E] truncate">
                    {profile?.displayName || user.displayName || "Account"}
                  </div>
                  <div className="text-[11px] text-[#5F6368] truncate">{user.email}</div>
                </div>
              </div>
              <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[#2F5D50] font-semibold">
                {profile?.role || "customer"}
              </span>
            </div>

            {isStaff && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#6E7378]">
                  <Shield className="w-3.5 h-3.5 text-[#2F5D50]" />
                  Workspace mode
                </div>
                <div className="flex border border-[#D4D8D2] text-[12px]">
                  <button
                    type="button"
                    onClick={() => onModeChange("customer")}
                    className={`flex-1 py-1.5 cursor-pointer ${
                      mode === "customer"
                        ? "bg-[#2F5D50] text-white font-medium"
                        : "bg-white text-[#4A4E53] hover:bg-[#F4F4F1]"
                    }`}
                  >
                    Customer Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => onModeChange("internal")}
                    className={`flex-1 py-1.5 border-l border-[#D4D8D2] cursor-pointer ${
                      mode === "internal"
                        ? "bg-[#2F5D50] text-white font-medium"
                        : "bg-white text-[#4A4E53] hover:bg-[#F4F4F1]"
                    }`}
                  >
                    Internal Ops
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleSaveContact} className="space-y-2 border-t border-[#ECECE8] pt-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#6E7378]">
                Private delivery contact (owner/admin only)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone number"
                  className="border border-[#D4D8D2] px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-[#2F5D50]"
                />
                <input
                  type="text"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                  className="border border-[#D4D8D2] px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-[#2F5D50]"
                />
              </div>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street address"
                className="w-full border border-[#D4D8D2] px-2.5 py-1.5 text-[12px] focus:outline-none focus:border-[#2F5D50]"
              />
              <button
                type="submit"
                disabled={busy}
                className="border border-[#D4D8D2] bg-white hover:bg-[#F4F4F1] disabled:opacity-50 px-3 py-1.5 text-[11.5px] font-medium text-[#1A1C1E] cursor-pointer"
              >
                Save private contact
              </button>
            </form>

            {profile?.role === "admin" && (
              <div className="border-t border-[#ECECE8] pt-3 space-y-1.5">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#6E7378]">
                  Admin database setup
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSeed()}
                  className="flex items-center gap-1.5 border border-[#D4D8D2] bg-[#FAFAF8] hover:bg-[#F0F2EF] disabled:opacity-50 px-3 py-1.5 text-[11.5px] font-medium text-[#1A1C1E] cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5 text-[#2F5D50]" />
                  Initialize Firestore Catalog & Vendor Costs
                </button>
              </div>
            )}

            {status && (
              <div className="text-[11.5px] text-[#2F5D50] bg-[#F3F8F5] border border-[#CFE0D6] px-2.5 py-1.5">
                {status}
              </div>
            )}

            <button
              type="button"
              onClick={() => void onSignOut()}
              className="w-full flex items-center justify-center gap-1.5 border border-[#E2E4E1] hover:bg-[#FDF3F2] hover:text-[#8E2A1B] py-1.5 text-[12px] text-[#4A4E53] cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
