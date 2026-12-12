/** @type {import('next').NextConfig} */
const nextConfig = {
  // ccxt büyük bir paket; bundle'a sokmadan Node modülü olarak yükle.
  serverExternalPackages: ["ccxt"],
};
export default nextConfig;
