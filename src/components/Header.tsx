"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { onAuthStateChanged, signOut, User } from "firebase/auth";

import { db } from "@/lib/firebase";
import { collection, query, where, onSnapshot } from "firebase/firestore";

export function Header() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [unreadCount, setUnreadCount] = useState(0);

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
      <div className="container mx-auto flex h-14 items-center justify-between">
        <Link href="/" className="flex items-center space-x-2">
          <span className="font-bold sm:inline-block">TCG Tracker 🎟️</span>
        </Link>
        <div className="flex items-center space-x-4">
          <nav className="flex items-center space-x-2">
            <Link href="/">
              <Button variant="ghost">Tournois</Button>
            </Link>
            {!loading && (
              user ? (
                <>
                  <Link href="/my-events">
                    <Button variant="ghost">Mes Tournois</Button>
                  </Link>
                  <Link href="/my-trips">
                    <Button variant="ghost">Mes Trajets</Button>
                  </Link>
                  <Link href="/friends">
                    <Button variant="ghost">Mes Amis</Button>
                  </Link>
                  <Link href="/profile">
                    <Button variant="ghost">Mon Profil</Button>
                  </Link>
                  <Link href="/notifications" className="relative flex items-center justify-center p-2 rounded-full hover:bg-muted ml-2">
                    <span className="text-xl">🔔</span>
                    {unreadCount > 0 && (
                      <span className="absolute top-0 right-0 -mt-1 -mr-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white">
                        {unreadCount > 99 ? '99+' : unreadCount}
                      </span>
                    )}
                  </Link>
                  <span className="text-sm font-medium text-muted-foreground mx-4 hidden lg:inline-block border-l pl-4">
                    {user.email}
                  </span>
                  <Button variant="outline" onClick={handleSignOut}>Déconnexion</Button>
                </>
              ) : (
                <Link href="/login">
                  <Button>Connexion</Button>
                </Link>
              )
            )}
          </nav>
        </div>
      </div>
    </header>
  );
}
