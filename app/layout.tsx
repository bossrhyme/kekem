export const metadata = { title: "USDT/TRY Arbitraj Tarayıcı" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="tr">
      <body
        style={{
          margin: 0,
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
          background: "#0d1117",
          color: "#e6edf3",
        }}
      >
        {children}
      </body>
    </html>
  );
}
