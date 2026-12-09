export default function AppFooter() {
  return (
    <footer className="site-footer">
      <span>© {new Date().getFullYear()} API Test. All rights reserved.</span>
      <span>Your token stays in memory and is never stored.</span>
    </footer>
  );
}
