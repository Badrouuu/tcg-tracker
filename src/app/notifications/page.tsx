"use client";

import { useEffect, useState } from "react";
import { db, auth } from "@/lib/firebase";
import { collection, query, where, orderBy, onSnapshot, doc, writeBatch } from "firebase/firestore";
import { onAuthStateChanged, User } from "firebase/auth";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Bell, Check, Ticket, CarFront } from "lucide-react";

interface AppNotification {
  id: string;
  userId: string;
  type: 'TICKET_OPEN' | 'CARPOOL_ACCEPTED' | 'NEW_MESSAGE';
  title: string;
  message: string;
  read: boolean;
  link: string;
  createdAt: number;
}

export default function NotificationsPage() {
  const [user, setUser] = useState<User | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (!currentUser) setLoading(false);
    });
    return () => unsubscribeAuth();
  }, []);

  useEffect(() => {
    if (!user) return;
    const q = query(
      collection(db, "notifications"),
      where("userId", "==", user.uid),
      orderBy("createdAt", "desc")
    );
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const notifs: AppNotification[] = [];
      snapshot.forEach((docSnap) => {
        notifs.push({ id: docSnap.id, ...docSnap.data() } as AppNotification);
      });
      setNotifications(notifs);
      setLoading(false);
    });
    return () => unsubscribe();
  }, [user]);

  const markAllAsRead = async () => {
    if (!user || notifications.filter(n => !n.read).length === 0) return;
    const batch = writeBatch(db);
    notifications.forEach((n) => {
      if (!n.read) {
        const ref = doc(db, "notifications", n.id);
        batch.update(ref, { read: true });
      }
    });
    await batch.commit();
  };

  const markAsRead = async (id: string, readStatus: boolean) => {
    if (readStatus) return;
    const batch = writeBatch(db);
    const ref = doc(db, "notifications", id);
    batch.update(ref, { read: true });
    await batch.commit();
  };

  if (loading) return <div className="p-8 text-center">Chargement des notifications...</div>;
  if (!user) return <div className="p-8 text-center">Connectez-vous pour voir vos notifications.</div>;

  return (
    <div className="container max-w-3xl mx-auto py-10 px-4">
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-3xl font-bold flex items-center gap-3">
          <Bell className="w-8 h-8 text-primary" />
          Mes Notifications
        </h1>
        {notifications.some(n => !n.read) && (
          <Button variant="outline" size="sm" onClick={markAllAsRead}>
            <Check className="w-4 h-4 mr-2" />
            Tout marquer comme lu
          </Button>
        )}
      </div>

      <div className="space-y-4">
        {notifications.length === 0 ? (
          <Card>
            <CardContent className="p-8 text-center text-muted-foreground flex flex-col items-center gap-2">
              <Bell className="w-12 h-12 opacity-20" />
              <p>Vous n'avez aucune notification pour le moment.</p>
            </CardContent>
          </Card>
        ) : (
          notifications.map((notif) => (
            <Link key={notif.id} href={notif.link || "#"} onClick={() => markAsRead(notif.id, notif.read)}>
              <Card className={`transition-colors hover:bg-muted/50 ${!notif.read ? 'bg-primary/5 border-primary/20' : ''}`}>
                <CardContent className="p-4 flex gap-4 items-start">
                  <div className={`p-2 rounded-full ${notif.type === 'TICKET_OPEN' ? 'bg-green-100 text-green-600' : 'bg-blue-100 text-blue-600'}`}>
                    {notif.type === 'TICKET_OPEN' ? <Ticket className="w-5 h-5" /> : <CarFront className="w-5 h-5" />}
                  </div>
                  <div className="flex-1">
                    <h3 className={`font-semibold ${!notif.read ? 'text-foreground' : 'text-muted-foreground'}`}>
                      {notif.title}
                    </h3>
                    <p className="text-sm text-muted-foreground mt-1">{notif.message}</p>
                    <span className="text-xs text-muted-foreground mt-2 block">
                      {new Date(notif.createdAt).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                  {!notif.read && (
                    <div className="w-3 h-3 bg-primary rounded-full mt-2" />
                  )}
                </CardContent>
              </Card>
            </Link>
          ))
        )}
      </div>
    </div>
  );
}
