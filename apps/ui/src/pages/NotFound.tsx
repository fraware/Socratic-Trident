import { useLocation, Link } from "react-router-dom";
import { useEffect } from "react";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Search } from "lucide-react";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <Layout>
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <div className="text-8xl font-serif font-bold text-muted-foreground/30 mb-4">
          404
        </div>
        <h1 className="font-serif text-2xl font-semibold text-foreground mb-2">
          Page not found
        </h1>
        <p className="text-muted-foreground mb-6 max-w-md">
          The session or page you're looking for doesn't exist or may have expired.
        </p>
        <div className="flex gap-3">
          <Link to="/">
            <Button>
              <ArrowLeft className="h-4 w-4 mr-2" />
              Start New Inquiry
            </Button>
          </Link>
        </div>
        <p className="text-xs text-muted-foreground mt-8 font-mono">
          Requested: {location.pathname}
        </p>
      </div>
    </Layout>
  );
};

export default NotFound;
