// Run from the project root with swift -enable-bare-slash-regex scripts/generate-side-material.swift.
// Static art from CardLink-side-one-shot-preview.html. No web view or runtime drawing.
import AppKit
let html = try String(contentsOfFile:"ui-preview/CardLink-side-one-shot-preview.html", encoding:.utf8)
func render(_ name:String, _ w:Int, _ h:Int, draw:(CGContext)->Void) throws {
    let canvas = CGContext(data:nil,width:w*3,height:h*3,bitsPerComponent:8,bytesPerRow:w*12,
        space:CGColorSpaceCreateDeviceRGB(),bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
    canvas.translateBy(x:0,y:CGFloat(h*3))
    canvas.scaleBy(x:3,y:-3)
    draw(canvas)
    let image = NSBitmapImageRep(cgImage:canvas.makeImage()!)
    try image.representation(using:.png,properties:[:])!.write(to:URL(fileURLWithPath:"assets/review-toolbar/side-"+name+".png"))
}
func color(_ value:Substring)->CGColor {
    let n = Int(value,radix:16)!
    return CGColor(red:CGFloat(n>>24)/255, green:CGFloat(n>>16&255)/255, blue:CGFloat(n>>8&255)/255, alpha:CGFloat(n&255)/255)
}
let (_,degrees,first,last) = html.firstMatch(of: /linear-gradient\((\d+)deg,#(\w{8}),#(\w{8})\)/)!.output
let angle = CGFloat(Double(degrees)!) * .pi / 180
let gradient = CGGradient(colorsSpace:CGColorSpaceCreateDeviceRGB(),colors:[color(first),color(last)] as CFArray,locations:nil)!
for (name,w,h) in [("pill",106,84),("levels",102,118),("reasons",132,225)] {
    try render(name,24,24) { c in
        c.scaleBy(x:24/CGFloat(w),y:24/CGFloat(h))
        let x=CGFloat(w)/2, y=CGFloat(h)/2, dx=sin(angle), dy = -cos(angle)
        let d=x*abs(dx)+y*abs(dy)
        c.drawLinearGradient(gradient,start:CGPoint(x:x-d*dx,y:y-d*dy),end:CGPoint(x:x+d*dx,y:y+d*dy),options:[])
    }
}
// The two SVG paths in positionMenus(), with x1=a=1, x2=c=9 and y=q=14.
let fill = html.firstMatch(of:/\.liquid-links path\{fill:#(\w{8})/)!.output.1
for (name,middle) in [("one",4),("two",5)] {
    for reverse in [false,true] {
        for dark in [false,true] {
            try render(name+(reverse ? "-left" : "")+(dark ? "-dark" : ""),10,28) { c in
                if reverse { c.translateBy(x:10,y:0); c.scaleBy(x:-1,y:1) }
                c.setFillColor(color(dark ? "525256e6" : fill))
                c.move(to:CGPoint(x:0,y:6))
                c.addCurve(to:CGPoint(x:10,y:0),control1:CGPoint(x:5,y:6),control2:CGPoint(x:middle,y:0))
                c.addLine(to:CGPoint(x:10,y:28))
                c.addCurve(to:CGPoint(x:0,y:22),control1:CGPoint(x:middle,y:28),control2:CGPoint(x:5,y:22))
                c.closePath()
                c.fillPath()
            }
        }
    }
}
