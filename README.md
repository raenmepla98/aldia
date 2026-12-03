# AlDía

Tus cuentas, cuotas y deudas, siempre al día. React + Vite + TypeScript, con Firebase (Auth + Firestore) y despliegue en Vercel.

## Desarrollo

```bash
npm install
cp .env.example .env.local   # pega la configuración web de Firebase
npm run dev
```

Sin las variables `VITE_FIREBASE_*` la app corre en modo demo (datos solo en el navegador).

## Despliegue

Cada push a `main` lo publica Vercel automáticamente. Las variables `VITE_FIREBASE_*` están configuradas en el proyecto de Vercel.

Las reglas de seguridad de Firestore están en `firestore.rules`.
