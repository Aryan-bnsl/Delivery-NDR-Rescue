import Login from "./form";
import { publicDemoEnabled } from "@/lib/auth";
export default function Page(){return <Login demo={publicDemoEnabled()}/>;}
