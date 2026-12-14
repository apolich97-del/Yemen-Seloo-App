import 'package:flutter/material.dart';

/// علامة مائية قطرية متكررة غير قابلة للنقر (IgnorePointer) لحماية عرض الأسعار.
class DiagonalQuoteWatermark extends StatefulWidget {
  const DiagonalQuoteWatermark({
    super.key,
    required this.quoteRef,
  });

  final String quoteRef;

  @override
  State<DiagonalQuoteWatermark> createState() => _DiagonalQuoteWatermarkState();
}

class _DiagonalQuoteWatermarkState extends State<DiagonalQuoteWatermark>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 18),
    )..repeat(reverse: true);
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final String ref =
        widget.quoteRef.trim().isEmpty ? 'YS-QUOTE' : widget.quoteRef.trim();
    final String label = 'يمن سيلو - عرض خاص للطلب رقم $ref';

    return Positioned.fill(
      child: IgnorePointer(
        ignoring: true,
        child: ClipRect(
          child: AnimatedBuilder(
            animation: _controller,
            builder: (BuildContext context, _) {
              final double driftX = (_controller.value - 0.5) * 28.0;
              final double driftY = (_controller.value - 0.5) * 18.0;
              return Opacity(
                opacity: 0.30,
                child: Transform.translate(
                  offset: Offset(driftX, driftY),
                  child: Transform.rotate(
                    angle: -0.45,
                    child: LayoutBuilder(
                      builder: (BuildContext context, BoxConstraints box) {
                        return OverflowBox(
                          maxWidth: box.maxWidth * 2.2,
                          maxHeight: box.maxHeight * 2.2,
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: List<Widget>.generate(8, (int row) {
                              return Padding(
                                padding: const EdgeInsets.symmetric(vertical: 26),
                                child: Row(
                                  mainAxisAlignment: MainAxisAlignment.center,
                                  children: List<Widget>.generate(3, (int col) {
                                    return Padding(
                                      padding: const EdgeInsets.symmetric(
                                          horizontal: 22),
                                      child: Text(
                                        label,
                                        textDirection: TextDirection.rtl,
                                        style: TextStyle(
                                          fontSize: 12.5,
                                          fontWeight: FontWeight.w800,
                                          letterSpacing: 0.4,
                                          color: Theme.of(context)
                                              .colorScheme
                                              .primary
                                              .withOpacity(0.32),
                                        ),
                                      ),
                                    );
                                  }),
                                ),
                              );
                            }),
                          ),
                        );
                      },
                    ),
                  ),
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}
