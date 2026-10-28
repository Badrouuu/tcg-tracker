"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { onAuthStateChanged, signOut, User } from "firebase/auth";

import { db } from "@/lib/firebase";
import { collection, query, where, onSnapshot } from "firebase/firestore";

import { useTranslation, Language } from "@/lib/translations";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export function Header() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);
  const { language, setLanguage, t } = useTranslation();

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoading(false);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      return;
    }
    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      where("read", "==", false)
    );
    const unsubscribeNotifs = onSnapshot(q, (snapshot) => {
      setUnreadCount(snapshot.size);
    });
    return () => unsubscribeNotifs();
  }, [user]);

  const handleSignOut = () => {
    signOut(auth);
  };

  return (
    <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
      <div className="container mx-auto flex h-14 items-center justify-between px-4">
        <Link href="/" className="flex items-center space-x-2">
          <span className="font-bold sm:inline-block">TCG Tracker 🎟️</span>
        </Link>
        <div className="flex items-center space-x-3">
          <nav className="flex items-center space-x-1 sm:space-x-2">
            <Link href="/">
              <Button variant="ghost">{t("nav_events")}</Button>
            </Link>
            {!loading && (
              user ? (
                <>
                  <Link href="/my-events">
                    <Button variant="ghost">{t("nav_my_events")}</Button>
                  </Link>
                  <Link href="/my-trips">
                    <Button variant="ghost">{t("nav_my_trips")}</Button>
                  </Link>
                  <Link href="/friends">
                    <Button variant="ghost">{t("nav_friends")}</Button>
                  </Link>
                  <Link href="/profile">
                    <Button variant="ghost">{t("nav_profile")}</Button>
                  </Link>
                  <Link href="/notifications" className="relative flex items-center justify-center p-2 rounded-full hover:bg-muted ml-1">
                    <span className="text-xl">🔔</span>
                    {unreadCount > 0 && (
                      <span className="absolute top-0 right-0 -mt-1 -mr-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </Link>
                  <Button variant="outline" onClick={handleSignOut} className="ml-2 hidden sm:inline-flex">
                    {t("nav_logout")}
                  </Button>
                </>
              ) : (
                <Link href="/login">
                  <Button>{t("nav_login")}</Button>
                </Link>
              )
            )}

            {/* Sélecteur de Langue */}
            <div className="ml-2">
              <Select value={language} onValueChange={(val) => setLanguage((val as Language) || "fr")}>
                <SelectTrigger className="w-[78px] h-8 text-xs font-bold border-muted-foreground/30">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="fr">🇫🇷 FR</SelectItem>
                  <SelectItem value="en">🇬🇧 EN</SelectItem>
                  <SelectItem value="es">🇪🇸 ES</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </nav>
        </div>
      </div>
    </header>
  );
}
