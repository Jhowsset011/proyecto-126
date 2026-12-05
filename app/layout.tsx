import type {Metadata} from 'next';
import './globals.css';
export const metadata:Metadata={title:'KODEX Radar · Demanda en República Dominicana',description:'Descubre productos, revisa señales de compra y decide con evidencia.',icons:{icon:'/favicon.svg'}};
export default function RootLayout({children}:Readonly<{children:React.ReactNode}>){return <html lang="es"><body>{children}</body></html>;}
